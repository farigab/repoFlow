export function fileRevisions(raw: string, initial: string) {
  let file = initial;
  const result: { hash: string; file: string; label: string; description: string }[] = [];
  const fields = raw.split('\0');
  for (let i = 0; i < fields.length; i++) {
    const value = fields[i];
    if (/^[a-f0-9]{40,64}\t/.test(value)) {
      const [hash, date, ...subject] = value.split('\t');
      result.push({ hash, file, label: subject.join(' '), description: hash.slice(0, 8) + ' · ' + date + ' · ' + file });
    } else if (/^R\d+$/.test(value.trim()) && fields[i + 2] === file) {
      file = fields[i + 1];
      i += 2;
    }
  }
  return result;
}
