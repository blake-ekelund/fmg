// The 224 mint lip butters and 411 holiday sets are awaiting label review.
// Keep this check independent of the catalog title and editable writing tips.
export function sassyClaimProblem(copy:string, references=""){
  const context=copy+" "+references;
  if(/\bspf(?=\b|\d)/i.test(copy) &&
     (/(?:^|[^\d])(?:224|411)-\d{2}-\d{2}(?!\d)/.test(context) ||
      /\b(?:mint lip (?:butter|balm)s?|holiday mint|holiday dreamer|ho ho glow|holly dazed|naughty (?:\+|and) nice|up to snow good|fa la la fabulous|sleigh all day)\b/i.test(copy) ||
      /\bholiday\b/i.test(copy) && /\b(?:lip (?:butter|balm)|gift set)s?\b/i.test(copy)))
    return "Leave SPF out of holiday lip butter and holiday set copy until the current label and Drug Facts are verified.";
  if(/\bvegan\b/i.test(copy) && (/(?:^|[^\d])(?:223|224|411)-\d{2}-\d{2}(?!\d)/.test(context) ||
     /\b(?:lip (?:butter|balm)|hand\s*(?:\+|and)\s*lip duo)s?\b/i.test(copy)))
    return "Remove vegan claims for lip butters and sets containing them.";
  if(/\b(?:heals? chapped lips|lifts? (?:your |her )?mood|strengthens? (?:the |your )?skin barrier|soothes? irritat(?:ed skin|ion)|(?:blocks?|shields?) [^.]{0,25}(?:rays|uv))\b/i.test(copy))
    return "Keep Sassy+Co benefits to verified descriptions of appearance or feel, even in a joke.";
  return "";
}
