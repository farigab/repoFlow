export function sensitiveFiles(paths: string[]) {
  return paths.filter(file => /(?:^|\/)(?:\.env(?:\..*)?|id_(?:rsa|ed25519|ecdsa)|credentials(?:\.json)?|[^/]+\.(?:key|p12|pfx|pem))$/i.test(file)
    && !/\.(?:example|sample|template)$/i.test(file));
}

export function protectedBranch(branch: string, rules: string[]) {
  return !!branch && rules.some(rule => rule === branch || (rule.endsWith('/*') && branch.startsWith(rule.slice(0, -1))));
}

export function diffTotals(raw: string) {
  let added = 0, removed = 0, binaries = 0;
  for (const row of raw.split('\n')) {
    if (!row) continue;
    const [a, d] = row.split('\t');
    if (a === '-') binaries++;
    else if (/^\d+$/.test(a) && /^\d+$/.test(d)) { added += Number(a); removed += Number(d); }
  }
  return { added, removed, binaries };
}
