import { Fragment } from "react";
import type { Block } from "@/lib/studio/design";

// Only plain text and recognized emphasis reach React, including on paste.
export function EmailCopy({b, field="text"}:{b:Block;field?:"text"|"detail"}) {
  const runs = field==="text"?b.textRuns:b.detailRuns;
  const value = b[field];
  if (!runs || runs.map(r=>r.value).join("")!==value) return <>{value}</>;
  return <>{runs.map((run,i)=>{
    let node = <Fragment>{run.value}</Fragment>;
    if (run.bold) node = <strong>{node}</strong>;
    if (run.italic) node = <em>{node}</em>;
    if (run.underline) node = <u>{node}</u>;
    return <Fragment key={i}>{node}</Fragment>;
  })}</>;
}
