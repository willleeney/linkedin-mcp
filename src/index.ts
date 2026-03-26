import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { browserManager } from "./browser.js";
import {
  getMyPosts,
  getPostLikes,
  getPostComments,
  getMyProfileSlug,
} from "./linkedin.js";

const server = new Server(
  { name: "linkedin-mcp", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

// ---------------------------------------------------------------------------
// List tools
// ---------------------------------------------------------------------------

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "get_my_posts",
      description:
        "Get your recent LinkedIn posts with engagement metrics (likes, comments, reposts). Returns post text, timestamps, and counts.",
      inputSchema: {
        type: "object" as const,
        properties: {
          max_posts: {
            type: "number",
            description: "Maximum number of posts to retrieve (default 10)",
          },
          profile_slug: {
            type: "string",
            description:
              "Your LinkedIn profile slug (e.g. 'john-doe-123'). Auto-detected if omitted.",
          },
        },
      },
    },
    {
      name: "get_post_likes",
      description:
        "Get the list of people who reacted to a specific LinkedIn post. Returns names, headlines, reaction types, and profile URLs.",
      inputSchema: {
        type: "object" as const,
        properties: {
          post_url: {
            type: "string",
            description:
              "Full URL of the LinkedIn post (e.g. https://www.linkedin.com/feed/update/urn:li:activity:123)",
          },
        },
        required: ["post_url"],
      },
    },
    {
      name: "get_post_comments",
      description:
        "Get comments on a specific LinkedIn post. Returns author names, comment text, timestamps, and like counts.",
      inputSchema: {
        type: "object" as const,
        properties: {
          post_url: {
            type: "string",
            description:
              "Full URL of the LinkedIn post (e.g. https://www.linkedin.com/feed/update/urn:li:activity:123)",
          },
        },
        required: ["post_url"],
      },
    },
    {
      name: "get_my_profile_slug",
      description:
        "Get your LinkedIn profile slug (the part after /in/ in your profile URL). Useful for constructing profile URLs.",
      inputSchema: {
        type: "object" as const,
        properties: {},
      },
    },
  ],
}));

// ---------------------------------------------------------------------------
// Handle tool calls
// ---------------------------------------------------------------------------

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case "get_my_posts": {
        const maxPosts = (args?.max_posts as number) ?? 10;
        const profileSlug = args?.profile_slug as string | undefined;
        const posts = await getMyPosts(profileSlug, maxPosts);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(posts, null, 2),
            },
          ],
        };
      }

      case "get_post_likes": {
        const postUrl = args?.post_url as string;
        if (!postUrl) throw new Error("post_url is required");
        const likes = await getPostLikes(postUrl);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(likes, null, 2),
            },
          ],
        };
      }

      case "get_post_comments": {
        const postUrl = args?.post_url as string;
        if (!postUrl) throw new Error("post_url is required");
        const comments = await getPostComments(postUrl);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(comments, null, 2),
            },
          ],
        };
      }

      case "get_my_profile_slug": {
        const slug = await getMyProfileSlug();
        return {
          content: [
            {
              type: "text" as const,
              text: slug,
            },
          ],
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      content: [{ type: "text" as const, text: `Error: ${message}` }],
      isError: true,
    };
  }
});

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);

  // Clean up browser on exit
  process.on("SIGINT", async () => {
    await browserManager.close();
    process.exit(0);
  });
  process.on("SIGTERM", async () => {
    await browserManager.close();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
