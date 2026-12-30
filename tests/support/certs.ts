/** Certificates made on the spot for tests: a private authority and servers signed by it. Never trusted outside the test process. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export type Cert = { key: string; cert: string };
export function testAuthority() {
  const dir = mkdtempSync(path.join(tmpdir(), "hs-ca-")), at = (n: string) => path.join(dir, n), ssl = (...a: string[]) => execFileSync("openssl", a, { stdio: ["ignore", "ignore", "pipe"], cwd: dir });
  ssl("req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", at("ca.key"), "-out", at("ca.crt"), "-subj", "/CN=Hoshyar test authority", "-days", "2");
  writeFileSync(at("index.txt"), ""); writeFileSync(at("serial"), "1000");
  writeFileSync(at("ca.cnf"), `[ca]\ndefault_ca=d\n[d]\ndatabase=${at("index.txt")}\nserial=${at("serial")}\nnew_certs_dir=${dir}\ncertificate=${at("ca.crt")}\nprivate_key=${at("ca.key")}\ndefault_md=sha256\npolicy=p\nunique_subject=no\ncopy_extensions=copy\n[p]\ncommonName=supplied\n`);
  let n = 0;
  const day = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().replace(/[-:T]/g, "").slice(0, 14) + "Z";
  const issue = (names: string[], from = -1, to = 1): Cert => {
    const f = `s${++n}`;
    ssl("req", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", at(`${f}.key`), "-out", at(`${f}.csr`), "-subj", `/CN=${names[0].replace("*", "star")}`, "-addext", `subjectAltName=${names.map((x) => `DNS:${x}`).join(",")}`);
    ssl("ca", "-batch", "-config", at("ca.cnf"), "-in", at(`${f}.csr`), "-out", at(`${f}.crt`), "-startdate", day(from), "-enddate", day(to), "-notext");
    return { key: readFileSync(at(`${f}.key`), "utf8"), cert: readFileSync(at(`${f}.crt`), "utf8") };
  };
  return { ca: readFileSync(at("ca.crt"), "utf8"), caFile: at("ca.crt"), issue };
}
