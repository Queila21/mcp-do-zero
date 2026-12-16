import "dotenv/config"; // lê o arquivo .env (a sua chave do Gemini)
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CreateMessageRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { Tool, Prompt, PromptMessage } from "@modelcontextprotocol/sdk/types.js";
import { confirm, input, select } from "@inquirer/prompts";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { generateText, jsonSchema, stepCountIs, tool, type ToolSet } from "ai";

// 1. Cria o cliente MCP
const mcp = new Client(
  { name: "test-client", version: "1.0.0" },
  { capabilities: { sampling: {} } } // avisa ao servidor: "eu sei responder sampling"
);

// 2. Diz COMO abrir o servidor: rodando "node build/server.js"
const transport = new StdioClientTransport({
  command: "node",
  args: ["build/server.js"],
  stderr: "ignore",
});

// 3. Conecta ao Gemini usando a chave do .env
const google = createGoogleGenerativeAI({ apiKey: process.env.GEMINI_API_KEY });
const MODELO = "gemini-3.5-flash-lite";

async function main() {
  // 4. Responde aos pedidos de SAMPLING que o servidor fizer
  mcp.setRequestHandler(CreateMessageRequestSchema, async (request) => {
    const texts: string[] = [];
    for (const message of request.params.messages) {
      // Só tratamos mensagens de texto
      if (Array.isArray(message.content) || message.content.type !== "text") continue;
      const text = await handleServerMessagePrompt({ role: message.role, content: message.content });
      if (text != null) texts.push(text);
    }
    return {
      role: "assistant",
      model: MODELO,
      stopReason: "endTurn",
      content: { type: "text", text: texts.join("\n") },
    };
  });

  await mcp.connect(transport);

  const [{ tools }, { prompts }, { resources }, { resourceTemplates }] = await Promise.all([
    mcp.listTools(),
    mcp.listPrompts(),
    mcp.listResources(),
    mcp.listResourceTemplates(),
  ]);

  console.log("Você está conectado! ✅");

  while (true) {
    const option = await select({
      message: "O que você quer fazer?",
      choices: ["Query", "Tools", "Resources", "Prompts", "Sair"],
    });

    if (option === "Sair") {
      await mcp.close();
      process.exit(0);
    }

    if (option === "Tools") {
      const toolName = await select({
        message: "Escolha uma tool",
        choices: tools.map((tool) => ({
          name: tool.annotations?.title || tool.name,
          value: tool.name,
          description: tool.description,
        })),
      });
      const tool = tools.find((t) => t.name === toolName);
      if (tool) await handleTool(tool);
    }

    if (option === "Resources") {
      const resourceUri = await select({
        message: "Escolha um resource",
        choices: [
          ...resources.map((r) => ({ name: r.name, value: r.uri, description: r.description })),
          ...resourceTemplates.map((r) => ({ name: r.name, value: r.uriTemplate, description: r.description })),
        ],
      });
      await handleResource(resourceUri);
    }

    if (option === "Prompts") {
      const promptName = await select({
        message: "Escolha um prompt",
        choices: prompts.map((p) => ({ name: p.name, value: p.name, description: p.description })),
      });
      const prompt = prompts.find((p) => p.name === promptName);
      if (prompt) await handlePrompt(prompt);
    }

    if (option === "Query") {
      try {
        await handleQuery(tools);
      } catch (erro) {
        console.log("❌ Erro ao falar com a IA:", (erro as Error).message);
      }
    }
  }
}

main();

// ─── Pergunta para a IA (e deixa ela usar as tools) ──────
async function handleQuery(tools: Tool[]) {
  const query = await input({ message: "Digite sua pergunta:" });

  const { text } = await generateText({
    model: google(MODELO),
    prompt: query,
    // Transforma cada tool do MCP numa tool que o Gemini entende
    tools: tools.reduce(
      (obj, t) => ({
        ...obj,
        [t.name]: tool({
          description: t.description,
          inputSchema: jsonSchema(t.inputSchema as any),
          execute: async (args) => {
            // Quando o Gemini decide usar a tool, chamamos o SEU servidor
            return await mcp.callTool({ name: t.name, arguments: args as Record<string, unknown> });
          },
        }),
      }),
      {} as ToolSet
    ),
    stopWhen: stepCountIs(5), // deixa a IA usar a tool e depois escrever a resposta final
  });

  console.log(text || "(a IA não respondeu com texto)");
}

// ─── Executa uma TOOL (manualmente, pelo menu) ───────────
async function handleTool(tool: Tool) {
  const args: Record<string, string> = {};

  for (const [key, value] of Object.entries(tool.inputSchema.properties ?? {})) {
    args[key] = await input({
      message: `Digite o valor de ${key} (${(value as { type: string }).type}):`,
    });
  }

  const res = await mcp.callTool({ name: tool.name, arguments: args });
  console.log((res.content as any)[0].text);
}

// ─── Lê um RESOURCE ──────────────────────────────────────
async function handleResource(uri: string) {
  let finalUri = uri;

  const paramMatches = uri.match(/{([^}]+)}/g);
  if (paramMatches) {
    for (const paramMatch of paramMatches) {
      const paramName = paramMatch.replace("{", "").replace("}", "");
      const paramValue = await input({ message: `Digite o valor de ${paramName}:` });
      finalUri = finalUri.replace(paramMatch, paramValue);
    }
  }

  const res = await mcp.readResource({ uri: finalUri });
  const texto = (res.contents[0] as any).text;
  console.log(JSON.stringify(JSON.parse(texto), null, 2));
}

// ─── Monta um PROMPT e (se quiser) envia para a IA ───────
async function handlePrompt(prompt: Prompt) {
  const args: Record<string, string> = {};

  for (const arg of prompt.arguments ?? []) {
    args[arg.name] = await input({ message: `Digite o valor de ${arg.name}:` });
  }

  const res = await mcp.getPrompt({ name: prompt.name, arguments: args });
  for (const message of res.messages) {
    await handleServerMessagePrompt(message);
  }
}

// ─── Mostra uma mensagem e pergunta se quer mandar para a IA ─
async function handleServerMessagePrompt(message: PromptMessage) {
  if (message.content.type !== "text") return;

  console.log(message.content.text);
  const run = await confirm({ message: "Quer enviar esse prompt para a IA?", default: true });
  if (!run) return;

  const { text } = await generateText({
    model: google(MODELO),
    prompt: message.content.text,
  });

  console.log(text);
  return text;
}