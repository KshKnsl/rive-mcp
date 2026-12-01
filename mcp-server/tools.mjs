import * as z from "zod/v4";
import { formatListRiveSummary } from "./discover.mjs";

const animationSchema = z.object({
  name: z.string(),
  durationFrames: z.number().optional(),
  framesPerSecond: z.number().optional(),
  durationSeconds: z.number().nullable().optional(),
  workStart: z.number().optional(),
  workEnd: z.number().optional(),
  loopType: z.union([z.number(), z.string()]).optional(),
});

const stateMachineSchema = z.object({
  name: z.string(),
  inputs: z.array(z.object({ name: z.string(), type: z.string() })),
});

const artboardSchema = z.object({
  name: z.string(),
  size: z.object({ width: z.number(), height: z.number() }),
  bounds: z.object({
    x: z.number(),
    y: z.number(),
    width: z.number(),
    height: z.number(),
  }),
  animations: z.array(animationSchema).optional(),
  stateMachines: z.array(stateMachineSchema).optional(),
  animationCount: z.number().optional(),
  stateMachineCount: z.number().optional(),
});

const inspectResultSchema = {
  fileName: z.string(),
  sizeBytes: z.number(),
  artboards: z.array(artboardSchema),
};

export function registerRiveTools(
  server,
  {
    inspectRiveFile,
    formatToolTextSummary,
    listRiveFiles,
    compareRiveFiles,
    formatCompareSummary,
  }
) {
  server.registerTool(
    "inspect_rive_file",
    {
      title: "Inspect Rive file",
      description:
        "Read metadata from a Rive .riv file: artboard names and dimensions, timeline animation names, and state machines with input names and types. Timing fields (durationFrames, framesPerSecond, durationSeconds, workStart, workEnd, loopType) are included only when includeAnimationDetails is true. filePath may be relative to the configured project root or an absolute path inside it.",
      inputSchema: {
        filePath: z
          .string()
          .min(1)
          .describe(
            "Path to a .riv file, relative to the configured root or absolute within it."
          ),
        artboardName: z
          .string()
          .optional()
          .describe("When set, return only the artboard with this name."),
        includeAnimations: z
          .boolean()
          .optional()
          .describe("Include animation names. Defaults to true."),
        includeAnimationDetails: z
          .boolean()
          .optional()
          .describe("Include animation timing fields. Defaults to false."),
        includeStateMachines: z
          .boolean()
          .optional()
          .describe("Include state machines and inputs. Defaults to true."),
        summary: z
          .boolean()
          .optional()
          .describe(
            "When true, return compact artboard rows with animationCount and stateMachineCount only."
          ),
      },
      outputSchema: inspectResultSchema,
      annotations: {
        title: "Inspect Rive file",
        readOnlyHint: true,
        openWorldHint: false,
      },
    },
    async ({
      filePath,
      artboardName,
      includeAnimations,
      includeAnimationDetails,
      includeStateMachines,
      summary,
    }) => {
      try {
        const result = await inspectRiveFile(filePath, {
          artboardName,
          includeAnimations,
          includeAnimationDetails,
          includeStateMachines,
          summary,
        });
        return {
          content: [{ type: "text", text: formatToolTextSummary(result) }],
          structuredContent: result,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Could not inspect Rive file: ${message}` }],
          isError: true,
        };
      }
    }
  );

  server.registerTool(
    "export_rive_artboard",
    {
      title: "Export Rive artboard JSON",
      description:
        "Return metadata for a single artboard in a .riv file (animation names and state machines). Set includeAnimationDetails to include animation timing fields. filePath may be relative to the configured project root or an absolute path inside it.",
      inputSchema: {
        filePath: z
          .string()
          .min(1)
          .describe("Path to a .riv file, relative to the configured root."),
        artboardName: z
          .string()
          .min(1)
          .describe("Artboard name to export."),
        includeAnimations: z
          .boolean()
          .optional()
          .describe("Include timeline animations. Defaults to true."),
        includeAnimationDetails: z
          .boolean()
          .optional()
          .describe("Include animation timing fields. Defaults to false."),
        includeStateMachines: z
          .boolean()
          .optional()
          .describe("Include state machines. Defaults to true."),
      },
      outputSchema: inspectResultSchema,
      annotations: {
        title: "Export Rive artboard JSON",
        readOnlyHint: true,
        openWorldHint: false,
      },
    },
    async ({
      filePath,
      artboardName,
      includeAnimations,
      includeAnimationDetails,
      includeStateMachines,
    }) => {
      try {
        const result = await inspectRiveFile(filePath, {
          artboardName,
          includeAnimations,
          includeAnimationDetails,
          includeStateMachines,
          summary: false,
        });
        if (result.artboards.length !== 1) {
          throw new Error(`No artboard named "${artboardName}".`);
        }
        return {
          content: [
            {
              type: "text",
              text: `Exported artboard "${artboardName}" from ${result.fileName}. Full JSON is in structuredContent.`,
            },
          ],
          structuredContent: result,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Could not export artboard: ${message}` }],
          isError: true,
        };
      }
    }
  );

  server.registerTool(
    "list_rive_files",
    {
      title: "List Rive files",
      description:
        "Discover .riv files under RIVE_MCP_ROOT. Prefer a narrow glob (e.g. **/assets/*.riv). The text response lists every path in the current page (not just a count). Paginated via limit/offset (default limit 50). Use filePath with inspect_rive_file.",
      inputSchema: {
        pattern: z
          .string()
          .optional()
          .describe('Glob relative to root. Default "**/*.riv" scans broadly; narrow when root is large.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(200)
          .optional()
          .describe("Max file rows returned (default 50, 25 when root is home)."),
        offset: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe("Skip this many matches before returning rows."),
        maxScan: z
          .number()
          .int()
          .min(1)
          .max(5000)
          .optional()
          .describe("Stop scanning after this many matches (safety cap)."),
      },
      outputSchema: {
        rootPath: z.string(),
        pattern: z.string(),
        count: z.number(),
        scanCap: z.number(),
        scanTruncated: z.boolean(),
        offset: z.number(),
        limit: z.number(),
        returned: z.number(),
        nextOffset: z.number().nullable(),
        limitedResponse: z.boolean(),
        largeRootHint: z.boolean().optional(),
        files: z.array(
          z.object({
            filePath: z.string(),
            sizeBytes: z.number(),
          })
        ),
      },
      annotations: {
        title: "List Rive files",
        readOnlyHint: true,
        openWorldHint: false,
      },
    },
    async ({ pattern, limit, offset, maxScan }) => {
      try {
        const result = await listRiveFiles({ pattern, limit, offset, maxScan });
        const summary = formatListRiveSummary(result);
        return {
          content: [{ type: "text", text: summary }],
          structuredContent: result,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Could not list Rive files: ${message}` }],
          isError: true,
        };
      }
    }
  );

  server.registerTool(
    "compare_rive_files",
    {
      title: "Compare Rive files",
      description:
        "Compare artboard names, dimensions, animations, and state machines between two .riv files under the project root.",
      inputSchema: {
        filePathA: z
          .string()
          .min(1)
          .describe("First .riv file path (relative to root or absolute within root)."),
        filePathB: z
          .string()
          .min(1)
          .describe("Second .riv file path (relative to root or absolute within root)."),
      },
      outputSchema: {
        identical: z.boolean(),
        fileA: z
          .object({
            filePath: z.string(),
            fileName: z.string(),
            sizeBytes: z.number(),
            artboardCount: z.number(),
            artboards: z.array(z.record(z.string(), z.unknown())),
          })
          .passthrough(),
        fileB: z
          .object({
            filePath: z.string(),
            fileName: z.string(),
            sizeBytes: z.number(),
            artboardCount: z.number(),
            artboards: z.array(z.record(z.string(), z.unknown())),
          })
          .passthrough(),
        artboardComparisons: z.array(z.record(z.string(), z.unknown())),
      },
      annotations: {
        title: "Compare Rive files",
        readOnlyHint: true,
        openWorldHint: false,
      },
    },
    async ({ filePathA, filePathB }) => {
      try {
        const result = await compareRiveFiles(filePathA, filePathB);
        return {
          content: [{ type: "text", text: formatCompareSummary(result) }],
          structuredContent: result,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Could not compare Rive files: ${message}` }],
          isError: true,
        };
      }
    }
  );
}