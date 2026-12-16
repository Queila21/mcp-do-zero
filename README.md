# MCP do zero: servidor + cliente com Gemini

Projeto de estudo do **Model Context Protocol (MCP)** em TypeScript: um servidor MCP e um cliente de terminal que usa o **Gemini** para conversar com o servidor.

## O que tem aqui

**Servidor MCP** (`src/server.ts`), via transporte **stdio**:

| Recurso | Nome | O que faz |
|---|---|---|
| Tool | `create-user` | cria um usuário (parâmetros validados com Zod e anotações de comportamento) |
| Tool | `create-random-user` | usa **sampling** para pedir à IA do cliente um usuário fictício |
| Resource | `users://all` | lista todos os usuários |
| Resource template | `users://{userId}/profile` | mostra um usuário pelo id |
| Prompt | `generate-fake-user` | modelo de mensagem para gerar um usuário a partir de um nome |

Os dados ficam em `src/data/users.json` (todos fictícios).

**Cliente MCP** (`src/client.ts`):

- menu interativo no terminal para listar e executar tools, resources e prompts
- **Query**: você escreve em linguagem natural e o Gemini decide qual tool do servidor usar
- responde aos pedidos de **sampling** do servidor com o Gemini, sempre pedindo a sua confirmação antes

## Como funciona

```
Gemini  ⇄  Cliente MCP (client.ts)  ⇄  Servidor MCP (server.ts)  →  users.json
                     JSON-RPC via stdio
```

## Como rodar

Pré-requisito: Node.js 20 ou mais recente.

1. Instale as dependências:
   ```bash
   npm install
   ```
2. Copie `.env.example` para `.env` e coloque a sua chave do Gemini (crie uma grátis em https://aistudio.google.com/apikey):
   ```
   GEMINI_API_KEY=sua_chave
   ```
3. Compile o servidor:
   ```bash
   npm run server:build
   ```
4. Rode o cliente:
   ```bash
   npm run client:dev
   ```

Para testar só o servidor numa interface visual, use o MCP Inspector:

```bash
npm run server:inspect
```

## Tecnologias

TypeScript · Node.js · [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) · Zod · AI SDK · Gemini · Inquirer
