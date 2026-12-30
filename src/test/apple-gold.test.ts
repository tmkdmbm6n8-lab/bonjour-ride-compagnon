import { execFileSync } from "node:child_process";
import { createPrivateKey, sign, X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { goldFromReceipt, readAppleReceipt } from "@/lib/apple-gold.server";
import { goldEntitlement } from "@/lib/driver-gold";
import { REVIEW_ORDER, reviewStep } from "@/lib/review-accounts";

const UID = "f5e52f03-03df-4bf2-abf2-0a221ce891a7";
const payload = { bundleId: "fr.strasdrive.ios", productId: "fr.strasdrive.gold.monthly", appAccountToken: UID.toUpperCase(), transactionId: "1", environment: "Production", expiresDate: Date.now() + 86400000, signedDate: Date.now(), price: 22990 };
let dir = "", root = "";
const file = (name: string) => join(dir, name);
const der = (name: string) => new X509Certificate(readFileSync(file(name))).raw.toString("base64");
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
function receipt(data: object, chain = ["leaf", "mid", "root"]) {
  const text = `${encode({ alg: "ES256", x5c: chain.map((name) => der(`${name}.pem`)) })}.${encode(data)}`;
  return `${text}.${sign("sha256", Buffer.from(text), { key: createPrivateKey(readFileSync(file("leaf.key"))), dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "gold-"));
  const ssl = (...args: string[]) => execFileSync("openssl", args, { stdio: "ignore" });
  for (const [name, curve] of [["root", "secp384r1"], ["mid", "secp384r1"], ["leaf", "prime256v1"]]) ssl("ecparam", "-name", curve, "-genkey", "-noout", "-out", file(`${name}.key`));
  ssl("req", "-x509", "-new", "-key", file("root.key"), "-subj", "/CN=Racine", "-days", "2", "-out", file("root.pem"));
  for (const [name, by, mark] of [["mid", "root", "6.2.1"], ["leaf", "mid", "6.11.1"]]) {
    writeFileSync(file("ext"), `basicConstraints=${name === "mid" ? "critical,CA:TRUE" : "CA:FALSE"}\n1.2.840.113635.100.${mark}=DER:0500\n`);
    ssl("req", "-new", "-key", file(`${name}.key`), "-subj", `/CN=${name}`, "-out", file("csr"));
    ssl("x509", "-req", "-in", file("csr"), "-CA", file(`${by}.pem`), "-CAkey", file(`${by}.key`), "-CAcreateserial", "-days", "2", "-extfile", file("ext"), "-out", file(`${name}.pem`));
  }
  root = new X509Certificate(readFileSync(file("root.pem"))).fingerprint256.replace(/:/g, "");
});

describe("Gold acheté avec Apple", () => {
  it("lit un reçu signé et refuse les faux", async () => {
    const good = receipt(payload);
    expect((await readAppleReceipt(good, root)).transactionId).toBe("1");
    await expect(readAppleReceipt(good)).rejects.toThrow("non reconnu");
    const [head, , signature] = good.split(".");
    await expect(readAppleReceipt(`${head}.${encode({ ...payload, expiresDate: 1 })}.${signature}`, root)).rejects.toThrow("non reconnu");
    await expect(readAppleReceipt(receipt(payload, ["mid", "mid", "root"]), root)).rejects.toThrow();
  });
  it("n'ouvre Gold que sur le compte qui a payé, et la commission réduite qu'après un vrai paiement", () => {
    expect(goldFromReceipt(payload, UID)).toMatchObject({ paid: true, trial: false });
    expect(goldFromReceipt({ ...payload, offerDiscountType: "FREE_TRIAL", price: 0 }, UID)).toMatchObject({ paid: false, trial: true });
    expect(goldFromReceipt({ ...payload, environment: "Sandbox" }, UID)).toMatchObject({ paid: false });
    expect(goldFromReceipt({ ...payload, revocationDate: 1 }, UID).until).toBe(0);
    expect(() => goldFromReceipt(payload, "autre")).toThrow("autre compte");
    expect(goldEntitlement({}, null, Date.now(), { until: Date.now() + 1000 })).toMatchObject({ active: true, included: false });
    expect(goldEntitlement({}, null, Date.now(), { until: Date.now() - 1 }).active).toBe(false);
  });
});

describe("comptes de démonstration d'Apple", () => {
  it("fait avancer la course toute seule", () => {
    const start = Date.parse("2026-12-30T10:00:00Z"), at = (s: number) => reviewStep("2026-12-30T10:00:00Z", start + s * 1000);
    expect([1, 10, 50, 100, 200].map(at)).toEqual(REVIEW_ORDER);
  });
});
