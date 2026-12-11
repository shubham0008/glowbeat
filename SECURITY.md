# Security

## Reporting a problem

Please report security problems privately, using **Report a vulnerability** on the repository's
[Security tab](https://github.com/shubham0008/glowbeat/security), not in a public issue.
You should get a reply within a week.

## What Glowbeat protects

- The bridge listens on `127.0.0.1` only and refuses requests without the extension's
  `X-Glowbeat` header, so other computers and ordinary web pages can't drive your lights.
- Local keys and Tuya API secrets stay in files listed in `.gitignore` on your computer.
- The extension sends only a colour, a brightness and a beat flag to the bridge. Nothing is uploaded.

## Known limits

- Tuya's local protocol is only as strong as each light's local key: anyone with the key on your
  network can control the light, with or without Glowbeat.
- Any program running on your own computer can reach the bridge on 127.0.0.1.
