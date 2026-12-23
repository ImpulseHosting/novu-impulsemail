import assert from "node:assert/strict";
import test from "node:test";
import { ImpulseMailEmailProvider } from "../dist/index.js";

test("ImpulseMailEmailProvider sends email, checks integration via @sink.test, and parses webhooks", async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: JSON.parse(init.body) });
    return new Response(
      JSON.stringify({ message_uid: "m_novu_1", accepted: 1, suppressed: [] }),
      { status: 202, headers: { "Content-Type": "application/json" } },
    );
  };

  const provider = new ImpulseMailEmailProvider({
    apiKey: "imk_novu",
    from: "hello@example.com",
    senderName: "Acme",
    stream: "transactional",
    listUnsubscribe: false,
    fetch: fakeFetch,
  });

  assert.equal(provider.id, "impulsemail");
  assert.equal(provider.channelType, "email");

  const sent = await provider.sendMessage({
    id: "novu-tx-1",
    to: "ada@example.org",
    subject: "Welcome",
    html: "<p>Hi Ada</p>",
    text: "Hi Ada",
    attachments: [{ name: "file.txt", file: Buffer.from("abc"), mime: "text/plain" }],
  });

  assert.equal(sent.id, "m_novu_1");
  assert.equal(calls[0].headers["Idempotency-Key"], "novu-tx-1");
  assert.equal(calls[0].body.from, "Acme <hello@example.com>");
  assert.equal(calls[0].body.attachments[0].content, Buffer.from("abc").toString("base64"));

  const check = await provider.checkIntegration({ to: "ignored@example.org", subject: "Check" });
  assert.equal(check.success, true);
  assert.deepEqual(calls[1].body.to, ["delivered+novu-check@sink.test"]);

  const event = { event_uid: "ev_99", message_uid: "m_novu_1", type: "delivered", timestamp: "2026-12-23T12:00:00Z" };
  assert.deepEqual(provider.getMessageId(event), ["m_novu_1"]);
  const parsed = provider.parseEventBody(event, "m_novu_1");
  assert.equal(parsed.status, "delivered");
  assert.equal(parsed.externalId, "ev_99");
});
