import { describe, expect, it } from "vitest";
import { collectFeeCodes } from "../pointbFieldMap";

const fees = (...codes: Array<[number, string]>) => ({
  detail: codes.map(([code, description]) => ({ code, description })),
});

describe("collectFeeCodes", () => {
  it("recognizes the codes Point B bills today", () => {
    const codes = collectFeeCodes([
      {
        po: "25448",
        fees: fees([1051, "Cust Pickup"], [1056, "PICK - PACK"], [1071, "AMAZ"], [3002, "Ord CHG/CXL"]),
      },
    ]);
    expect(codes.every((c) => c.known)).toBe(true);
  });

  it("flags a new code and names each order it was on once", () => {
    const codes = collectFeeCodes([
      { po: "100", fees: fees([1011, "BaseOrderCha"], [9999, "Mystery"], [9999, "Mystery"]) },
      { po: "101", fees: fees([1011, "BaseOrderCha"]) },
      { po: "102", fees: fees([9999, "Mystery"]) },
    ]);
    expect(codes.filter((c) => !c.known)).toEqual([
      { code: 9999, description: "Mystery", known: false, orders: ["100", "102"] },
    ]);
  });
});
