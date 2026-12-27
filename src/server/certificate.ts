import { X509Certificate, createPrivateKey, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import net from "node:net";

// A certificate this computer makes for itself, so that what goes between it and
// the person's phone is encrypted. No company vouches for it, which is why a phone
// warns about it the first time. Written out by hand here because Node can read
// certificates but not make them.

const tag = (id: number, ...parts: (Buffer | number[])[]): Buffer => {
  const body = Buffer.concat(parts.map((p) => Buffer.from(p)));
  const n = body.length;
  return Buffer.concat([Buffer.from([id, ...(n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255])]), body]);
};
const list = (...parts: Buffer[]) => tag(0x30, ...parts);
const number = (b: Buffer) => tag(0x02, b[0]! & 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b);
const bits = (b: Buffer) => tag(0x03, [0], b);
const id = (dotted: string) => {
  const [a, b, ...rest] = dotted.split(".").map(Number) as [number, number, ...number[]];
  const bytes = [a * 40 + b];
  for (const n of rest) {
    const groups = [n & 127];
    for (let left = n >> 7; left; left >>= 7) groups.unshift((left & 127) | 128);
    bytes.push(...groups);
  }
  return tag(0x06, bytes);
};
const time = (d: Date) => tag(0x18, Buffer.from(`${d.toISOString().slice(0, 19).replace(/[-:T]/g, "")}Z`));
const named = (name: string) => list(tag(0x31, list(id("2.5.4.3"), tag(0x0c, Buffer.from(name)))));
const extra = (dotted: string, value: Buffer) => list(id(dotted), tag(0x04, value));

export interface Certificate {
  cert: string;
  key: string;
  until: string;
}

/** Good for two years, for this computer's names and addresses. */
export function makeCertificate(name: string, places: string[], from = new Date()): Certificate {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const until = new Date(from.getTime() + 730 * 86_400_000);
  const how = list(id("1.2.840.10045.4.3.2")); // ECDSA with SHA-256
  const serial = randomBytes(16);
  serial[0] = (serial[0]! & 0x7f) | 0x40;
  const names = places.map((p) => (net.isIPv4(p) ? tag(0x87, p.split(".").map(Number)) : tag(0x82, Buffer.from(p))));
  const body = list(
    tag(0xa0, number(Buffer.from([2]))),
    number(serial),
    how,
    named(name),
    list(time(new Date(from.getTime() - 86_400_000)), time(until)),
    named(name),
    publicKey.export({ type: "spki", format: "der" }) as Buffer,
    tag(
      0xa3,
      list(
        extra("2.5.29.19", list()), // not an authority of any kind
        extra("2.5.29.15", tag(0x03, [7, 0x80])), // only signs its own greetings
        extra("2.5.29.37", list(id("1.3.6.1.5.5.7.3.1"))), // for a web server
        extra("2.5.29.17", list(...names)),
      ),
    ),
  );
  const whole = list(body, how, bits(sign("sha256", body, privateKey)));
  const cert = `-----BEGIN CERTIFICATE-----\n${whole.toString("base64").match(/.{1,64}/g)!.join("\n")}\n-----END CERTIFICATE-----\n`;
  return { cert, key: privateKey.export({ type: "pkcs8", format: "pem" }) as string, until: until.toISOString() };
}

/** Whether a certificate that was kept can still be used. */
export function stillGood(c: Certificate | undefined, now = Date.now()): c is Certificate {
  if (!c) return false;
  try {
    return new X509Certificate(c.cert).checkPrivateKey(createPrivateKey(c.key)) && Date.parse(c.until) - now > 7 * 86_400_000;
  } catch {
    return false;
  }
}
