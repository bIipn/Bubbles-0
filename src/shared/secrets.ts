// Things that must never be written down in memory, whoever tries.

const SECRETS: [RegExp, string][] = [
  [/\b(sk|pk|rk|xai|ghp|gho|github_pat|glpat|xox[abpr]|AIza|AKIA|GOCSPX)[-_A-Za-z0-9]{12,}/, "a key"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "a private key"],
  [/\b(pass(word|code|phrase)|pin)\b\s*(is|:|=)\s*\S+/i, "a password"],
  [/\b\d{3}-\d{2}-\d{4}\b/, "a Social Security number"],
];

function cardNumber(text: string): boolean {
  for (const run of text.match(/\b(?:\d[ -]?){13,19}\b/g) ?? []) {
    const digits = run.replace(/\D/g, "");
    let sum = 0;
    for (let i = 0; i < digits.length; i++) {
      let d = Number(digits[digits.length - 1 - i]);
      if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
      sum += d;
    }
    if (digits.length >= 13 && sum % 10 === 0) return true;
  }
  return false;
}

/** What a line seems to give away, or nothing. */
export function secretIn(text: string): string | undefined {
  return SECRETS.find(([pattern]) => pattern.test(text))?.[1] ?? (cardNumber(text) ? "a card number" : undefined);
}
