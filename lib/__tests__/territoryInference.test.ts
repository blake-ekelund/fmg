import { describe, expect, it } from "vitest";
import {
  buildTerritoryIndex,
  inferTerritory,
  newCustomerCustomFields,
  type TerritorySample,
} from "../territoryInference";

const s = (state: string, zip: string, agency: string, code: string, lastSo = "2026-06-01"): TerritorySample => ({
  state, zip, agency, code, lastSo,
});

const samples: TerritorySample[] = [
  ...Array.from({ length: 5 }, () => s("TX", "78701", "KEITH SMITH", "190")),
  s("TX", "75001", "KETIH SMITH", "190"), // typo'd name, same code
  s("TX", "77001", "STREET BRANDS", "195"), // one-off
  ...Array.from({ length: 4 }, () => s("OH", "43201", "GMA", "178")),
  ...Array.from({ length: 3 }, () => s("OH", "45201", "GMA", "205")),
  s("PA", "19103", "NI HOUSE", "100"),
  s("WY", "82001", "SALES PRODUCERS", "210", "2019-01-01"), // only an old customer
];
const index = buildTerritoryIndex(samples, "2025-01-01");

describe("inferTerritory", () => {
  it("votes by state and uses the common spelling of the agency", () => {
    expect(inferTerritory(index, { state: "tx", zip: "79999" })).toMatchObject({
      agency: "KEITH SMITH", code: "190", basis: "state", agree: 6, of: 7,
    });
  });

  it("lets a well-populated ZIP prefix override the state (Ohio's split codes)", () => {
    expect(inferTerritory(index, { state: "OH", zip: "45202-1234" })).toMatchObject({
      code: "205", basis: "zip3", agree: 3, of: 3,
    });
    expect(inferTerritory(index, { state: "OH", zip: "44000" })).toMatchObject({ code: "178", basis: "state" });
  });

  it("falls back to older customers, then to NI HOUSE", () => {
    expect(inferTerritory(index, { state: "WY" })).toMatchObject({ code: "210", basis: "state" });
    expect(inferTerritory(index, { state: "HI" })).toEqual({
      agency: "NI HOUSE", code: "100", basis: "house", agree: 0, of: 0,
    });
  });
});

describe("newCustomerCustomFields", () => {
  it("sets the territory fields and the sales rep to the agency name", () => {
    const t = inferTerritory(index, { state: "TX" });
    expect(newCustomerCustomFields(t, new Date(2026, 11, 3))).toEqual({
      "Territory Agency": "KEITH SMITH",
      "Territory Code": "190",
      "Territory Sales Rep Name": "KEITH SMITH",
      "Customer Since": "12/3/2026",
    });
  });
});
