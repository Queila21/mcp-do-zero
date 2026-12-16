import { z } from "zod";
import fs from "node:fs/promises";
import { McpServer,  ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CreateMessageResultSchema } from "@modelcontextprotocol/sdk/types.js";
// Onde está o nosso "banco de dados"
const USERS_FILE = new URL("../src/data/users.json", import.meta.url);

// Lê todos os usuários do arquivo
async function readUsers() {
  const texto = await fs.readFile(USERS_FILE, "utf-8");
  return JSON.parse(texto);
}

// Adiciona um usuário novo e salva no arquivo
async function createUser(user: { name: string; email: string; address: string; phone: string }) {
  const users = await readUsers();
  const id = users.length + 1;
  users.push({ id, ...user });
  await fs.writeFile(USERS_FILE, JSON.stringify(users, null, 2));
  return id;
}

// 1. Cria o servidor, com um nome e uma versão
const server = new McpServer({
  name: "test",
  version: "1.0.0",
});

// (aqui depois vamos adicionar tools, resources e prompts)

// 2. Liga o servidor usando o transporte stdio


server.tool(
  "create-user",                              // 1. nome da tool
  "Cria um novo usuário no banco de dados",   // 2. descrição (a IA lê isso para decidir quando usar)
  {                                           // 3. parâmetros que a tool recebe
    name: z.string(),
    email: z.string(),
    address: z.string(),
    phone: z.string(),
  },
  {                                           // 4. anotações: dicas para o cliente sobre o comportamento
    title: "Criar usuário",
    readOnlyHint: false,     // ela ALTERA dados (não é só leitura)
    destructiveHint: false,  // mas não apaga nada
    idempotentHint: false,   // chamar 2 vezes cria 2 usuários
    openWorldHint: true,     // mexe com algo fora do servidor (o arquivo)
  },
  async (params) => {                         // 5. o que a tool faz quando é chamada
    try {
      const id = await createUser(params);
      return { content: [{ type: "text", text: `Usuário ${id} criado com sucesso` }] };
    } catch {
      return { content: [{ type: "text", text: "Falha ao salvar o usuário" }] };
    }
  }
);

server.resource(
  "users",                // 1. nome do resource
  "users://all",          // 2. o endereço (URI) dele
  {                       // 3. informações sobre ele
    description: "Lista todos os usuários do banco de dados",
    title: "Usuários",
    mimeType: "application/json",   // diz que o conteúdo é JSON
  },
  async (uri) => {        // 4. o que acontece quando alguém lê esse resource
    const users = await readUsers();
    return {
      contents: [
        {
          uri: uri.href,
          text: JSON.stringify(users),
          mimeType: "application/json",
        },
      ],
    };
  }
);

server.resource(
  "user-details",
  new ResourceTemplate("users://{userId}/profile", { list: undefined }),
  {
    description: "Detalhes de um usuário específico",
    title: "Detalhes do usuário",
    mimeType: "application/json",
  },
  async (uri, { userId }) => {
    const users = await readUsers();
    const user = users.find((u: any) => u.id === parseInt(userId as string));

    if (!user) {
      return {
        contents: [
          {
            uri: uri.href,
            text: JSON.stringify({ error: "Usuário não encontrado" }),
            mimeType: "application/json",
          },
        ],
      };
    }

    return {
      contents: [
        {
          uri: uri.href,
          text: JSON.stringify(user),
          mimeType: "application/json",
        },
      ],
    };
  }
);

server.prompt(
  "generate-fake-user",                          // 1. nome do prompt
  "Gera um usuário fictício a partir de um nome", // 2. descrição
  {                                              // 3. campos que o usuário preenche
    name: z.string(),
  },
  ({ name }) => {                                // 4. monta a mensagem
    return {
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Gere um usuário fictício com o nome ${name}. O usuário deve ter email, endereço e telefone realistas.`,
          },
        },
      ],
    };
  }
);
server.tool(
  "create-random-user",
  "Cria um usuário aleatório com dados fictícios",
  {
    title: "Criar usuário aleatório",
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  async () => {
    // 1. Pede ao CLIENTE que gere um texto com a IA dele
    const res = await server.server.request(
      {
        method: "sampling/createMessage",
        params: {
          messages: [
            {
              role: "user",
              content: {
                type: "text",
                text: "Gere dados de um usuário fictício. O usuário precisa ter name, email, address e phone. Responda APENAS com um objeto JSON, sem texto extra nem formatação.",
              },
            },
          ],
          maxTokens: 1024,
        },
      },
      CreateMessageResultSchema
    );

    // 2. Confere se a IA respondeu com texto
    if (res.content.type !== "text") {
      return { content: [{ type: "text", text: "Falha ao gerar os dados do usuário" }] };
    }

    // 3. Transforma o texto em objeto e salva
    try {
      const fakeUser = JSON.parse(
        res.content.text
          .trim()
          .replace(/^```json/, "")
          .replace(/```$/, "")
          .trim()
      );
      const id = await createUser(fakeUser);
      return { content: [{ type: "text", text: `Usuário ${id} criado com sucesso` }] };
    } catch {
      return { content: [{ type: "text", text: "Falha ao gerar os dados do usuário" }] };
    }
  }
);
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main();