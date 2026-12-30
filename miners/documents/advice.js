// Where each kind of document is checked and what to look at, for when the text itself gives nothing to test.
const KINDS = [
  [/\b(?:land|property) title\b|\btitle deed\b|\bdeed\b|\bcertificate of occupancy\b|\bC of O\b/i, "land title", "Search the land registry by the title or plot number and compare the owner, the plan, the size and any charges on it. Then check the seal, the registrar's signature and the file number against the registry's copy."],
  [/\b(?:degree|diploma|transcript|academic|school) ?(?:certificate|record)?\b|\buniversity\b/i, "academic record", "Ask the registrar or the university's verification service with the graduate's name, year and certificate number. Compare the award title, class, signatories and grades with that year's format."],
  [/\bpassport\b|\b(?:national )?id(?:entity)? card\b|\bdriv\w+ licen[cs]e\b|\bvisa\b/i, "identity document", "Check the machine-readable lines and their check digits against the printed details, read the chip if it has one, and look at the hologram, the tactile print and the photo edge under angled and ultraviolet light."],
  [/\bbank statement\b|\bstatement of account\b|\bpayslip\b/i, "financial statement", "Check that each running balance follows from the one before, that dates fall on working days and that the account format is the bank's. Then ask the bank to confirm it, or view it in online banking."],
  [/\b(?:birth|death|marriage) certificate\b/i, "civil certificate", "Ask the civil registry for a certified copy by entry number, date and district, and compare the names, dates, registrar and paper security features."],
  [/\b(?:invoice|receipt|purchase order)\b/i, "business paper", "Check the company and tax numbers in public registers, recompute the totals and tax, and confirm the bank details by calling a number you already have, never the one on the paper."],
  [/\b(?:contract|agreement|will|power of attorney|affidavit|court order|judgment)\b/i, "legal document", "Compare the signatures and initials with the original held by the other party, the notary or the court, check the date and page numbers, and look the case or notary number up in the public register."],
  [/\b(?:pdf|e-?sign\w*|digital(?:ly)? sign\w*|electronic)\b/i, "digital file", "Open the signature panel to see who signed, whether the certificate chain is trusted and whether anything changed after signing. Look at the metadata for a later edit date or an image editor, and compare the file's SHA-256 with the issuer's."],
  [/\bcertificate\b|\blicen[cs]e\b|\bpermit\b/i, "certificate", "Look the number up in the issuer's public register and compare the holder, dates and scope. Check the seal, signatures and any QR code, which should open the issuer's own site."],
  [/\b(?:scan|photo|photograph|copy|image)\b/i, "scan", "A scan can't show paper, ink or raised seals, so ask for the original or a certified copy. In the image, look for text of a different sharpness, uneven baselines and a repeated background."],
];

export function howToCheck(text) {
  const [, name, steps] = KINDS.find(([pattern]) => pattern.test(text)) ?? [];
  return steps ? { name, steps } : { name: "document", steps: "Confirm it with the issuer by its number and date. Compare its seal, signature, layout and spelling with one known to be genuine, check that dates and sums agree, and ask for the original file and its SHA-256 if it is digital." };
}

const FEATURES = "Genuine secure documents carry features that a copier can't repeat: a watermark and a security thread seen against the light, raised print you can feel, microprint that turns to dots when copied, ink that changes colour, a hologram, and fibres or marks that glow under ultraviolet light. Check two or more, compare with one known to be real, and confirm the serial number with the issuer.";
const SIGNATURE = "A digital signature shows who signed and that nothing changed afterwards. It is valid only when the certificate chain is trusted, the certificate was in date and not revoked at signing, and the signed bytes still match. A picture of a signature proves none of this.";
const TAMPER = "Signs of tampering are fonts, spacing or sharpness that differ within a line, figures that no longer add up, dates out of order, a repeated or misaligned background, an edit date later than the issue date, and an image editor named in the metadata.";
export function generally(text) {
  if (/\b(?:security features?|banknotes?|watermark|hologram|counterfeit)\b/i.test(text)) return FEATURES;
  if (/\b(?:digital(?:ly)? sign\w*|e-?sign\w*|certificate chain|electronic signature)\b/i.test(text)) return SIGNATURE;
  if (/\b(?:tamper\w*|alter\w*|edited|photoshop\w*|forger\w*|forged|fake)\b/i.test(text)) return `${TAMPER} ${howToCheck(text).steps}`;
  const { name, steps } = howToCheck(text);
  return `The usual checks for ${/^[aeiou]/.test(name) ? "an" : "a"} ${name}: ${steps}`;
}
