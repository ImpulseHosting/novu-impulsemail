export interface ImpulseMailNovuConfig {
  apiKey: string;
  from: string;
  senderName?: string;
  baseUrl?: string;
  stream?: "transactional" | "broadcast";
  listUnsubscribe?: boolean;
  fetch?: typeof globalThis.fetch;
}

export interface NovuAttachment {
  file: Buffer | Uint8Array | string;
  name?: string;
  mime?: string;
  cid?: string;
  disposition?: "attachment" | "inline";
}

export interface NovuEmailOptions {
  to: string | string[];
  subject: string;
  html?: string;
  text?: string;
  from?: string;
  senderName?: string;
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  attachments?: NovuAttachment[];
  headers?: Record<string, string>;
  id?: string;
  customData?: Record<string, unknown>;
}

export interface NovuSendResult {
  id: string;
  date: string;
}

export interface NovuCheckIntegrationResponse {
  success: boolean;
  message: string;
  code: "SUCCESS" | "INVALID_CREDENTIALS" | "BAD_REQUEST" | "SERVER_ERROR";
}

export interface NovuEmailEventBody {
  status: "delivered" | "bounced" | "complained" | "opened" | "clicked" | "dropped" | "sent";
  date: string;
  externalId?: string;
  attempts?: number;
  response?: string;
  row: Record<string, unknown>;
}

const EVENT_STATUS_MAP: Record<string, NovuEmailEventBody["status"]> = {
  delivered: "delivered",
  bounced: "bounced",
  soft_bounced: "bounced",
  complained: "complained",
  opened: "opened",
  clicked: "clicked",
  suppressed: "dropped",
  failed: "dropped",
  accepted: "sent",
};

/**
 * Novu-compatible Email Provider (`IEmailProvider`) for ImpulseMail (`POST /v1/send`).
 *
 * Drop-in compatible with `@novu/stateless` and Novu provider pipelines.
 */
export class ImpulseMailEmailProvider {
  readonly id = "impulsemail";
  readonly channelType = "email" as const;

  readonly #apiKey: string;
  readonly #from: string;
  readonly #senderName?: string;
  readonly #baseUrl: string;
  readonly #stream: "transactional" | "broadcast";
  readonly #listUnsubscribe?: boolean;
  readonly #fetchImpl: typeof globalThis.fetch;

  constructor(config: ImpulseMailNovuConfig) {
    if (!config?.apiKey?.trim()) {
      throw new Error("ImpulseMailEmailProvider requires a non-empty apiKey");
    }
    this.#apiKey = config.apiKey.trim();
    this.#from = config.from;
    this.#senderName = config.senderName;
    this.#baseUrl = (config.baseUrl || "https://api.impulsemail.io").replace(/\/+$/, "").replace(/\/v1$/, "");
    this.#stream = config.stream ?? "transactional";
    this.#listUnsubscribe = config.listUnsubscribe;
    this.#fetchImpl = config.fetch ?? globalThis.fetch;
  }

  async sendMessage(options: NovuEmailOptions): Promise<NovuSendResult> {
    const rawFrom = options.from || this.#from;
    const senderName = options.senderName || this.#senderName;
    const from = senderName && !rawFrom.includes("<") ? `${senderName} <${rawFrom}>` : rawFrom;

    const payload: Record<string, unknown> = {
      from,
      to: Array.isArray(options.to) ? options.to : [options.to],
      subject: options.subject,
      stream: this.#stream,
    };

    if (options.html) payload.html = options.html;
    if (options.text) payload.text = options.text;
    if (options.cc?.length) payload.cc = options.cc;
    if (options.bcc?.length) payload.bcc = options.bcc;
    if (options.replyTo) payload.reply_to = options.replyTo;
    if (options.headers && Object.keys(options.headers).length > 0) payload.headers = options.headers;
    if (this.#listUnsubscribe !== undefined) payload.list_unsubscribe = this.#listUnsubscribe;

    if (options.attachments?.length) {
      payload.attachments = options.attachments.map((att) => {
        const b64 =
          typeof att.file === "string"
            ? att.file
            : Buffer.from(att.file).toString("base64");
        return {
          filename: att.name || "attachment",
          content: b64,
          content_type: att.mime || "application/octet-stream",
          disposition: att.disposition === "inline" ? "inline" : "attachment",
          ...(att.cid ? { content_id: att.cid.replace(/^<|>$/g, "") } : {}),
        };
      });
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.#apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": "impulsemail-novu/1.0.0",
    };
    if (options.id) {
      headers["Idempotency-Key"] = String(options.id);
    }

    const res = await this.#fetchImpl(`${this.#baseUrl}/v1/send`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });

    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error(
        `ImpulseMail send failed (${res.status}): ${String(data.detail || data.error || res.statusText)}`,
      );
    }

    return {
      id: String(data.message_uid || data.id || ""),
      date: new Date().toISOString(),
    };
  }

  async checkIntegration(options: NovuEmailOptions): Promise<NovuCheckIntegrationResponse> {
    try {
      const res = await this.sendMessage({
        ...options,
        to: ["delivered+novu-check@sink.test"],
        subject: options.subject || "Novu ImpulseMail integration check",
        text: options.text || "Integration verified via @sink.test.",
      });
      return {
        success: true,
        message: `Connected (simulated message_uid: ${res.id})`,
        code: "SUCCESS",
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        message: msg,
        code: msg.includes("(401)") || msg.includes("(403)") ? "INVALID_CREDENTIALS" : "BAD_REQUEST",
      };
    }
  }

  getMessageId(body: Record<string, unknown> | Array<Record<string, unknown>>): string[] {
    const rows = Array.isArray(body) ? body : [body];
    return rows
      .map((r) => String(r?.message_uid || (r?.data as Record<string, unknown> | undefined)?.message_uid || ""))
      .filter(Boolean);
  }

  parseEventBody(
    body: Record<string, unknown> | Array<Record<string, unknown>>,
    identifier: string,
  ): NovuEmailEventBody | undefined {
    const rows = Array.isArray(body) ? body : [body];
    const match = rows.find((r) => {
      const uid = String(r?.message_uid || (r?.data as Record<string, unknown> | undefined)?.message_uid || "");
      return uid === identifier;
    });
    if (!match) return undefined;

    const rawType = String(match.type || match.event || "").toLowerCase();
    const status = EVENT_STATUS_MAP[rawType];
    if (!status) return undefined;

    return {
      status,
      date: String(match.timestamp || match.ts || new Date().toISOString()),
      externalId: String(match.event_uid || identifier),
      response: typeof match.reason === "string" ? match.reason : undefined,
      row: match,
    };
  }
}

export default ImpulseMailEmailProvider;
