export type Mode = "general" | "coding" | "data" | "documents" | "image" | "english";

export interface Source {
  ref: number;
  /** "web" for a web search result; documents have no type */
  type?: "web";
  document_id?: string;
  filename?: string;
  page?: number | null;
  chunk_index?: number;
  score?: number | null;
  method?: string;
  title?: string;
  url?: string;
  excerpt: string;
}

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  model: string | null;
  status: "complete" | "stopped" | "error" | "streaming";
  image_ids: string[];
  sources: Source[];
  created_at: string;
}

export interface Conversation {
  id: string;
  title: string;
  mode: Mode;
  model: string | null;
  context: { document_ids?: string[]; dataset_id?: string };
  created_at: string;
  updated_at: string;
  snippet?: string | null;
}

export interface ConversationDetail extends Conversation {
  messages: Message[];
}

export interface ModelInfo {
  name: string;
  size_bytes: number;
  modified_at: string;
  family: string | null;
  parameter_size: string | null;
  quantization: string | null;
  capabilities: { chat: boolean; vision: boolean; embedding: boolean; coding: boolean };
}

export interface Assignment {
  model: string | null;
  installed: boolean;
}

export interface RecommendedModel {
  name: string;
  role: string;
  size_gb: number;
  description: string;
  installed: boolean;
}

export interface ModelsResponse {
  connected: boolean;
  error: string | null;
  models: ModelInfo[];
  assignments: { general: Assignment; coding: Assignment; vision: Assignment; embedding: Assignment };
  recommended: RecommendedModel[];
  free_disk_gb: number;
}

export interface Health {
  status: string;
  app: string;
  version: string;
  /** "ollama" on a laptop, "groq" on the live site */
  provider?: "ollama" | "groq";
  /** On the live site this describes Groq */
  ollama: { url: string; connected: boolean; version: string | null; error: string | null };
  warnings?: string[];
  features?: { web_search: boolean };
}

export interface AppSettings {
  ollama_url: string;
  general_model: string;
  coding_model: string;
  vision_model: string;
  embedding_model: string;
  temperature: number;
  max_tokens: number;
  context_length: number;
  keep_alive: string;
  history_messages: number;
  voice_model: "base" | "small";
  voice_language: "auto" | "en" | "ur";
}

export interface VoiceStatus {
  available: boolean;
  error: string | null;
  /** true on the live site: Groq runs Whisper, nothing to download */
  cloud?: boolean;
  engine?: string;
  max_seconds?: number;
  model: string;
  model_downloaded: boolean;
  models: Record<string, { repo: string; size_mb: number; description: string; downloaded: boolean }>;
  download: { state: "idle" | "downloading" | "done" | "error"; model: string | null; error: string | null };
}

export interface DocumentItem {
  id: string;
  filename: string;
  file_type: string;
  size_bytes: number;
  pages: number;
  characters: number;
  chunk_count: number;
  status: "processing" | "ready" | "failed";
  index_type: "vector" | "keyword";
  embedding_model: string | null;
  error: string | null;
  created_at: string;
}

export interface DatasetItem {
  id: string;
  filename: string;
  file_type: string;
  size_bytes: number;
  rows: number;
  columns: number;
  sheet_name: string | null;
  created_at: string;
}

export interface ImageItem {
  id: string;
  filename: string;
  width: number;
  height: number;
  size_bytes: number;
  url: string;
  created_at: string;
}

export interface ColumnProfile {
  name: string;
  dtype: string;
  kind: string;
  missing: number;
  missing_pct: number;
  unique: number;
  sample_values: unknown[];
  stats?: { mean: number | null; std: number | null; min: number | null; p25: number | null; median: number | null; p75: number | null; max: number | null; sum: number | null; outliers_iqr: number };
  top_values?: { value: string; count: number }[];
  date_range?: { min: string; max: string };
}

export interface DataAnalysis {
  dataset: DatasetItem;
  sheets: string[];
  profile: {
    rows: number;
    columns: number;
    duplicate_rows: number;
    total_missing: number;
    memory_kb: number;
    column_profiles: ColumnProfile[];
    strong_correlations: { a: string; b: string; r: number }[];
  };
  suggestions: { issue: string; action: string; code: string }[];
  preview: { columns: string[]; rows: unknown[][] };
}

export interface ChartData {
  kind: "bar" | "line" | "scatter";
  x_label: string;
  y_label: string;
  data: { label?: string; value?: number | null; x?: number; y?: number }[];
}

export interface ToolSpec {
  id: string;
  title: string;
  options: Record<string, string[]>;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: { model?: string; install_command?: string; alternative?: string; alternative_command?: string; purpose?: string };
}
