import { requestJson, throwIfMissingApiKey } from "./http.ts";
import type { SearchProvider, SearchResponse, SearchResult } from "./types.ts";

const PERPLEXITY_API_URL = "https://api.perplexity.ai/search";

interface PerplexityRawResult {
  title?: string;
  url?: string;
  snippet?: string;
  date?: string | null;
  last_updated?: string | null;
}

interface PerplexityRawResponse {
  results?: PerplexityRawResult[];
  id?: string;
  server_time?: string | null;
}

function normalizePerplexityResults(results: PerplexityRawResult[]): SearchResult[] {
  return results.map((r) => ({
    title: r.title ?? "",
    url: r.url ?? "",
    snippet: r.snippet ?? "",
  }));
}

export class PerplexityProvider implements SearchProvider {
  readonly name = "perplexity";
  readonly label = "Perplexity";
  readonly envVar = "PERPLEXITY_API_KEY";
  private readonly apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  async search(query: string, maxResults: number, signal?: AbortSignal): Promise<SearchResponse> {
    throwIfMissingApiKey(this.envVar, this.apiKey);

    const raw = await requestJson<PerplexityRawResponse>(
      this.name,
      PERPLEXITY_API_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({ query, max_results: maxResults }),
      },
      signal,
    );
    return { query, results: normalizePerplexityResults(raw.results ?? []) };
  }
}
