import "dotenv/config";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";
import { 
  getRecentEmails, 
  getEmailContent, 
  summarizeEmailInternally,
  searchEmails,
  getUnreadEmails,
  markAsRead,
  sendEmail,
  replyToEmail
} from "./emailClient.js";

// Initialize the MCP server
const server = new Server(
  {
    name: "email-mcp-server",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// Register the list tools handler
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "list_recent_emails",
        description: "List the most recent emails in the inbox.",
        inputSchema: {
          type: "object",
          properties: {
            limit: { type: "number", description: "Maximum number of emails to return (default 10)" },
          },
        },
      },
      {
        name: "read_email",
        description: "Read the full body content of a specific email by ID.",
        inputSchema: {
          type: "object",
          properties: {
            id: { type: "string", description: "The ID of the email to read" },
          },
          required: ["id"],
        },
      },
      {
        name: "search_emails",
        description: "Search for emails matching a query in the sender or subject.",
        inputSchema: {
          type: "object",
          properties: {
            query: { type: "string", description: "The text to search for" },
            limit: { type: "number", description: "Maximum number of emails to return" },
          },
          required: ["query"],
        },
      },
      {
        name: "get_unread_emails",
        description: "Fetch a list of recent UNREAD emails.",
        inputSchema: {
          type: "object",
          properties: {
            limit: { type: "number", description: "Maximum number of emails to return" },
          },
        },
      },
      {
        name: "mark_as_read",
        description: "Mark an email as read in the inbox.",
        inputSchema: {
          type: "object",
          properties: {
            id: { type: "string", description: "The ID of the email to mark as read" },
          },
          required: ["id"],
        },
      },
      {
        name: "summarize_email",
        description: "Get an AI summary of a specific email by ID.",
        inputSchema: {
          type: "object",
          properties: {
            id: { type: "string", description: "The ID of the email to summarize" },
          },
          required: ["id"],
        },
      },
      {
        name: "send_email",
        description: "Send a brand new email to an address.",
        inputSchema: {
          type: "object",
          properties: {
            to: { type: "string", description: "The recipient email address" },
            subject: { type: "string", description: "The subject line" },
            body: { type: "string", description: "The plaintext body of the email" }
          },
          required: ["to", "subject", "body"],
        },
      },
      {
        name: "reply_to_email",
        description: "Reply to an existing email thread using its original ID.",
        inputSchema: {
          type: "object",
          properties: {
            original_email_id: { type: "string", description: "The ID of the email to reply to" },
            body: { type: "string", description: "The text of your reply" }
          },
          required: ["original_email_id", "body"],
        },
      }
    ],
  };
});

// Register the call tool handler
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  try {
    switch (request.params.name) {
      case "list_recent_emails": {
        const limit = typeof request.params.arguments?.limit === "number" ? request.params.arguments.limit : 10;
        const emails = await getRecentEmails(limit);
        return { content: [{ type: "text", text: JSON.stringify(emails, null, 2) }] };
      }

      case "read_email": {
        const id = String(request.params.arguments?.id);
        if (!id || id === "undefined") throw new McpError(ErrorCode.InvalidParams, "Email ID is required");
        const content = await getEmailContent(id);
        return { content: [{ type: "text", text: content }] };
      }

      case "search_emails": {
        const query = String(request.params.arguments?.query);
        if (!query || query === "undefined") throw new McpError(ErrorCode.InvalidParams, "Query is required");
        const limit = typeof request.params.arguments?.limit === "number" ? request.params.arguments.limit : 10;
        const emails = await searchEmails(query, limit);
        return { content: [{ type: "text", text: JSON.stringify(emails, null, 2) }] };
      }

      case "get_unread_emails": {
        const limit = typeof request.params.arguments?.limit === "number" ? request.params.arguments.limit : 10;
        const emails = await getUnreadEmails(limit);
        return { content: [{ type: "text", text: JSON.stringify(emails, null, 2) }] };
      }

      case "mark_as_read": {
        const id = String(request.params.arguments?.id);
        if (!id || id === "undefined") throw new McpError(ErrorCode.InvalidParams, "Email ID is required");
        await markAsRead(id);
        return { content: [{ type: "text", text: `Successfully marked email ${id} as read.` }] };
      }

      case "summarize_email": {
         const id = String(request.params.arguments?.id);
         if (!id || id === "undefined") throw new McpError(ErrorCode.InvalidParams, "Email ID is required");
         const summary = await summarizeEmailInternally(id);
         return { content: [{ type: "text", text: summary }] };
      }

      case "send_email": {
        const to = String(request.params.arguments?.to);
        const subject = String(request.params.arguments?.subject);
        const body = String(request.params.arguments?.body);
        if (!to || !subject || !body) throw new McpError(ErrorCode.InvalidParams, "to, subject, and body are required");
        const result = await sendEmail(to, subject, body);
        return { content: [{ type: "text", text: result }] };
      }

      case "reply_to_email": {
        const original_email_id = String(request.params.arguments?.original_email_id);
        const body = String(request.params.arguments?.body);
        if (!original_email_id || !body) throw new McpError(ErrorCode.InvalidParams, "original_email_id and body are required");
        const result = await replyToEmail(original_email_id, body);
        return { content: [{ type: "text", text: result }] };
      }

      default:
        throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${request.params.name}`);
    }
  } catch (error) {
    if (error instanceof McpError) throw error;
    return {
      content: [{ type: "text", text: `Error processing request: ${error instanceof Error ? error.message : String(error)}` }],
      isError: true,
    };
  }
});

// Start the server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Email MCP Server running on stdio");
}

main().catch((error) => {
  console.error("Server error:", error);
  process.exit(1);
});
