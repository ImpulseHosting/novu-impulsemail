# ImpulseMail Provider for Novu (`@impulsemail/novu`)

Official zero-dependency **Novu** email provider (`IEmailProvider`) backed by the ImpulseMail HTTPS API (`POST /v1/send`), built-in `@sink.test` integration health checks, and webhook delivery-event parsing.

## Install

```bash
npm install @impulsemail/novu
```

## Usage with `@novu/stateless`

```ts
import { NovuStateless } from "@novu/stateless";
import { ImpulseMailEmailProvider } from "@impulsemail/novu";

const novu = new NovuStateless();

await novu.registerProvider(
  new ImpulseMailEmailProvider({
    apiKey: process.env.IMPULSEMAIL_API_KEY!,
    from: "hello@yourdomain.com",
    senderName: "Acme",
    stream: "transactional",
    listUnsubscribe: false,
  }),
);
```

## License

MIT — Practical Objects, LLC dba Impulse Hosting
