import {
  EditorialGenerationResultSchema,
  LineGenerationResultSchema,
  type ContentGenerationProvider,
  type EditorialGenerationInput,
  type EditorialGenerationResult,
  type LineGenerationResult,
  type LyricGenerationInput,
} from "@/modules/content-generation";
import { ContentGenerationProviderError } from "@/modules/content-generation";
import { OpenAIResponsesClient } from "./openai-responses.client";
import { resolveOpenAIContentModel, resolveOpenAIContentTimeoutMs } from "./openai-config";

const lineResultJsonSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    lines: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          index: { type: "integer" },
          text: { type: "string" },
        },
        required: ["index", "text"],
      },
    },
  },
  required: ["lines"],
} as const;

const editorialJsonSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    about: { type: "string" },
    whenToListen: { type: "string" },
  },
  required: ["about", "whenToListen"],
} as const;

function lyricPayload(input: LyricGenerationInput): string {
  return JSON.stringify({ lines: input.lines, ...(input.references?.length ? { references: input.references } : {}) });
}

function parseLineResult(value: unknown): LineGenerationResult {
  const parsed = LineGenerationResultSchema.safeParse(value);
  if (!parsed.success) {
    throw new ContentGenerationProviderError(
      "OpenAI output did not match the lyric-line contract.",
      true,
      "invalid_contract",
    );
  }
  return parsed.data;
}

export class OpenAIContentGenerationAdapter implements ContentGenerationProvider {
  constructor(private readonly client: OpenAIResponsesClient) {}

  async romanize(input: LyricGenerationInput): Promise<LineGenerationResult> {
    return parseLineResult(await this.client.generateStructured({
      schemaName: "romanized_lyrics",
      schema: lineResultJsonSchema,
      instructions: [
        "Romanize Burmese song lyrics for RomanizedMM.",
        "Return exactly one output line for every input line.",
        "Keep every input index unchanged and in the same order.",
        "Preserve blank lines as blank text.",
        "Use sentence case, NOT Title Case: capitalize only the first letter of each sentence, not the first letter of every word.",
        "Keep subsequent words lowercase except proper names, acronyms, and intentionally capitalized English text. After sentence-ending punctuation, capitalize the first letter of the next sentence.",
        "Preserve section labels, interjections, names, and intentional English text rather than inventing content.",
        "Do not translate meaning. Do not add commentary.",
        "When references are provided, use their Burmese-to-Romanized mappings as editorial spelling examples, prioritizing exact Burmese matches.",
        "Only romanize the input lines. References are context, not additional output lines. Never copy an example whose Burmese text does not match the source.",
      ].join(" "),
      input: lyricPayload(input),
    }));
  }

  async translateMeaning(input: LyricGenerationInput): Promise<LineGenerationResult> {
    return parseLineResult(await this.client.generateStructured({
      schemaName: "english_meaning",
      schema: lineResultJsonSchema,
      instructions: [
        "Translate Burmese song lyrics into natural concise English meaning for RomanizedMM.",
        "Return exactly one output line for every input line.",
        "Keep every input index unchanged and in the same order.",
        "Preserve blank lines as blank text.",
        "Every sentence must begin with a capital letter.",
        "Preserve section labels and interjections where appropriate.",
        "Use English and Latin-script text only. Romanize names and interjections that do not have an English equivalent; never leave Myanmar-script characters in the output.",
        "Do not romanize. Do not add commentary outside the corresponding line.",
      ].join(" "),
      input: lyricPayload(input),
    }));
  }

  async generateEditorialMetadata(input: EditorialGenerationInput): Promise<EditorialGenerationResult> {
    const generated = await this.client.generateStructured({
      schemaName: "song_editorial_metadata",
      schema: editorialJsonSchema,
      instructions: [
        "Write editorial metadata for RomanizedMM based only on the supplied song context and lyrics.",
        "about must be exactly one concise line with no line breaks, and MUST start with this exact structure: '<Song Name>, meaning <English meaning of the song title in no more than 3-4 words>, is a Burmese song about ...'. Use the provided songName verbatim at the start. Replace both placeholders with actual text and finish the sentence by describing the song's themes or emotional content concisely.",
        "The title meaning is a brief natural English gloss, not a translation of the full lyrics. Infer it only from reliable supplied context; avoid inventing unrelated meanings or factual history.",
        "whenToListen must be exactly one concise line with no line breaks and MUST begin with the exact words 'When you are ' followed by an appropriate mood or situation (for example, 'When you are feeling nostalgic...').",
        "Use the English meaning as the primary semantic reference when it is provided.",
        "Romanization is pronunciation context only, not a source of new facts.",
        "Do not invent release dates, albums, artist facts, awards, or external metadata.",
      ].join(" "),
      input: JSON.stringify({
        songName: input.songName,
        artistNames: input.artistNames,
        lines: input.lines,
        romanizedLines: input.romanizedLines,
        meaningLines: input.meaningLines,
      }),
    });

    const parsed = EditorialGenerationResultSchema.safeParse(generated);
    if (!parsed.success) {
      throw new ContentGenerationProviderError(
        "OpenAI output did not match the editorial contract.",
        true,
        "invalid_contract",
      );
    }
    return parsed.data;
  }
}

export function createOpenAIContentGenerationAdapter(environment: NodeJS.ProcessEnv = process.env) {
  const apiKey = environment.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error("OPENAI_API_KEY is required for content generation.");

  return new OpenAIContentGenerationAdapter(new OpenAIResponsesClient({
    apiKey,
    model: resolveOpenAIContentModel(environment),
    timeoutMs: resolveOpenAIContentTimeoutMs(environment),
  }));
}
