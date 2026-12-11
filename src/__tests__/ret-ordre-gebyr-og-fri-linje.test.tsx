/**
 * Gebyr der kan fjernes, og frie linjer med egen pris på en ordre.
 *
 * Frederik (mail 10. dec 2026): "Kan du gøre sådan at jeg kan fjerne det her
 * gebyr på 200,- på en ordre, og at jeg kan tilføje en selvvalgt pris på
 * Levering, opsætning, nedtagning og afhentning."
 *
 * Før var eneste udvej "Aftalt pris", som overskriver hele summen med ét tal —
 * så stod der hverken opsætning eller gebyr nogen steder. Nu kan gebyret slås
 * fra på ordren, og en fri linje står med sin egen pris på aftalen og fakturaen.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { screen, waitFor, fireEvent } from "@testing-library/react";
import AdminPage from "@/app/admin/page";
import { renderAdmin } from "./adminTestUtils";
import { catalogPrice } from "@/lib/products";
import {
  DEFAULT_CUSTOM_LABEL,
  orderItemsFromBooking,
  parseCustomLines,
  rebuildOrder,
  type CatalogEntry,
} from "@/lib/orderEdit";

const KATALOG: CatalogEntry[] = [
  { id: "party", name: "Lille højtalerpakke", price: 595, kind: "speaker", size: '2× 10" Alto' },
  { id: "mikrofon", name: "Trådløs mikrofon", price: 295, kind: "addon" },
];
const lookup = (id: string) => KATALOG.find((e) => e.id === id);

describe("Frie linjer med egen pris", () => {
  it("lægges til ordren som kurv-vare uden produkt-id, mærket som admins egen", () => {
    const { order } = rebuildOrder([{ id: "party", qty: 1 }], lookup, {
      custom: [{ label: "Levering, opsætning, nedtagning og afhentning", price: 1500 }],
    });
    expect(order.cartItems).toContainEqual({ name: "Levering, opsætning, nedtagning og afhentning", price: 1500, custom: true });
    expect(order.subtotal).toBe(595 + 1500);
    expect(order.total).toBe(595 + 1500);
  });

  it("rabatkoden rører ikke den aftalte pris på en fri linje", () => {
    const { order } = rebuildOrder([{ id: "party", qty: 1 }], lookup, {
      discountPct: 10,
      custom: [{ label: "Opsætning", price: 1000 }],
    });
    // 595 − 10 % = 535,5 — plus de 1000 kr der er aftalt i kroner
    expect(order.total).toBe(535.5 + 1000);
  });

  it("en ordre kan bestå af en fri linje alene — fx ren opsætning", () => {
    const { order } = rebuildOrder([], lookup, { custom: [{ label: "Opsætning af kundens eget anlæg", price: 800 }] });
    expect(order.speakerId).toBe("effects-only");
    expect(order.total).toBe(800);
  });

  it("kommer tilbage som frie linjer, når ordren åbnes igen — ikke som døde linjer", () => {
    const { items, legacy, custom } = orderItemsFromBooking(
      {
        speaker: "Lille højtalerpakke",
        speakerId: "party",
        cartItems: [
          { name: "Opsætning", price: 1500, custom: true },
          { name: "Højtaler vi ikke har mere", price: 400 },
        ],
        addons: [],
        addonIds: [],
      },
      lookup,
    );
    expect(items).toEqual([{ id: "party", qty: 1 }]);
    expect(custom).toEqual([{ label: "Opsætning", price: 1500 }]);
    expect(legacy).toEqual([{ label: "Højtaler vi ikke har mere", price: 400, kind: "kurv" }]);
  });

  it("valideres: tekst er påkrævet, prisen skal være et beløb fra 0 og op", () => {
    expect(parseCustomLines(undefined)).toEqual({ custom: [] });
    expect(parseCustomLines([{ label: " Opsætning ", price: "1500" }])).toEqual({ custom: [{ label: "Opsætning", price: 1500 }] });
    expect("error" in parseCustomLines([{ label: "", price: 100 }])).toBe(true);
    expect("error" in parseCustomLines([{ label: "Opsætning", price: -5 }])).toBe(true);
    expect("error" in parseCustomLines([{ label: "Opsætning", price: "mange" }])).toBe(true);
    expect("error" in parseCustomLines("ikke en liste")).toBe(true);
  });
});

/* ───── Admin: modalen ───── */

const booking = {
  id: "booking_1765000000000_gebyr1",
  speaker: "Lille højtalerpakke",
  speakerId: "party",
  speakerSize: '2× 10" Alto',
  period: "Fre 11. dec → Man 14. dec (3 dage)",
  pickup: new Date(Date.now() + 86400000).toISOString(),
  returnDate: new Date(Date.now() + 4 * 86400000).toISOString(),
  days: 3,
  addons: [],
  addonIds: [],
  // Uden pickupDay/returnDay regnes gebyret ikke om — det der står på ordren gælder
  outsideHoursFee: 200,
  total: 795,
  name: "Stephen Paul",
  email: "accounting@eksempel.dk",
  phone: "60108176",
  comment: "",
  status: "bekraeftet",
  createdAt: new Date().toISOString(),
};

function mockStorage() {
  const store = new Map<string, string>([["admin_secret", "hemmelig"]]);
  const api = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
  };
  Object.defineProperty(window, "localStorage", { value: api, configurable: true });
  Object.defineProperty(window, "sessionStorage", { value: { ...api }, configurable: true });
}

function mockMobile(mobile: boolean) {
  window.matchMedia = ((q: string) => ({
    matches: mobile, media: q, addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false,
  })) as never;
}

function mockApi(bookings: unknown[]) {
  (global.fetch as unknown as { mockImplementation: (f: unknown) => void }).mockImplementation((url: string) =>
    Promise.resolve({
      ok: true,
      json: () =>
        Promise.resolve(
          String(url).startsWith("/api/products")
            ? { speakers: null, addons: null, rentalProducts: null }
            : String(url).startsWith("/api/bookings-update")
              ? { ok: true, booking: { ...bookings[0] as object } }
              : { bookings },
        ),
    }),
  );
}

function sidsteOpdatering() {
  const kald = (global.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls
    .filter((c) => String(c[0]).startsWith("/api/bookings-update"));
  return JSON.parse((kald[kald.length - 1][1] as { body: string }).body);
}

async function aabnRetOrdre() {
  renderAdmin(<AdminPage />);
  await waitFor(() => expect(screen.getByText("Stephen Paul")).toBeInTheDocument());
  fireEvent.click(screen.getByText("Stephen Paul").closest('[role="button"]')!);
  fireEvent.click(screen.getByText("✏️ Ret ordre"));
  await waitFor(() => expect(screen.getByLabelText("Email")).toBeInTheDocument());
}

/** Beløbet ud for "Ny total" i modalen */
function nyTotal(): string {
  return screen.getByText("Ny total").parentElement!.textContent!.replace("Ny total", "").trim();
}

beforeEach(() => {
  vi.clearAllMocks();
  mockStorage();
  mockMobile(true);
});

describe("Ret ordre: gebyret kan fjernes", () => {
  it("trækker gebyret ud af totalen og sender waiveFee til serveren", async () => {
    mockApi([booking]);
    await aabnRetOrdre();
    const pakke = catalogPrice("party");

    await waitFor(() => expect(nyTotal()).toBe(`${pakke + 200} kr`));
    fireEvent.click(screen.getByText("Fjern gebyret"));
    expect(nyTotal()).toBe(`${pakke} kr`);
    expect(screen.getByText("Gendan gebyret")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Gem ændringer"));
    await waitFor(() => expect(sidsteOpdatering().waiveFee).toBe(true));
  });

  it("husker at gebyret er fjernet, når ordren åbnes igen", async () => {
    mockApi([{ ...booking, outsideHoursFee: 0, outsideHoursFeeWaived: true, total: 595 }]);
    await aabnRetOrdre();
    // Serveren har sat gebyret til 0, og modalen regner heller ikke et nyt — så
    // uden datoer er der ikke noget gebyr at vise. Men hakket er sat.
    fireEvent.click(screen.getByText("Gem ændringer"));
    await waitFor(() => expect(sidsteOpdatering().waiveFee).toBe(true));
  });
});

describe("Ret ordre: fri linje med egen pris", () => {
  it("er udfyldt med opsætning og afhentning, og lægger prisen til ordren", async () => {
    mockApi([booking]);
    await aabnRetOrdre();
    const pakke = catalogPrice("party");

    expect((screen.getByLabelText("Fri linje med egen pris") as HTMLInputElement).value).toBe(DEFAULT_CUSTOM_LABEL);
    fireEvent.change(screen.getByLabelText("Pris for fri linje i kr"), { target: { value: "1500" } });
    fireEvent.click(screen.getByText("Tilføj"));

    expect(screen.getByText(DEFAULT_CUSTOM_LABEL)).toBeInTheDocument();
    expect(nyTotal()).toBe(`${pakke + 200 + 1500} kr`);

    // Prisen kan rettes direkte på linjen
    fireEvent.change(screen.getByLabelText(`Pris for ${DEFAULT_CUSTOM_LABEL}`), { target: { value: "1200" } });
    expect(nyTotal()).toBe(`${pakke + 200 + 1200} kr`);

    fireEvent.click(screen.getByText("Gem ændringer"));
    await waitFor(() => {
      const body = sidsteOpdatering();
      expect(body.custom).toEqual([{ label: DEFAULT_CUSTOM_LABEL, price: 1200 }]);
      expect(body.items).toEqual([{ id: "party", qty: 1 }]);
    });
  });

  it("viser en gemt fri linje med sin pris og kan fjerne den igen", async () => {
    mockApi([{ ...booking, cartItems: [{ name: "Opsætning hos kunden", price: 900, custom: true }], total: 1695 }]);
    await aabnRetOrdre();

    // Navnet står også på ordrekortet bag modalen — prisfeltet findes kun i modalen
    await waitFor(() => expect(screen.getByLabelText("Pris for Opsætning hos kunden")).toBeInTheDocument());
    expect((screen.getByLabelText("Pris for Opsætning hos kunden") as HTMLInputElement).value).toBe("900");

    fireEvent.click(screen.getByLabelText("Fjern Opsætning hos kunden"));
    fireEvent.click(screen.getByText("Gem ændringer"));
    await waitFor(() => expect(sidsteOpdatering().custom).toEqual([]));
  });
});

/* ───── Serveren og fakturaen: kilde-niveau ───── */

describe("Serveren tager frie linjer og fjernet gebyr med", () => {
  const src = readFileSync(join(process.cwd(), "functions/api/bookings-update.ts"), "utf8");
  const faktura = readFileSync(join(process.cwd(), "functions/api/invoice.ts"), "utf8");

  it("validerer de frie linjer og sætter gebyret til 0, når det er fjernet", () => {
    expect(src).toContain("parseCustomLines(body.custom)");
    expect(src).toContain("const gebyrFjernet = body.waiveFee === true");
    expect(src).toContain("gebyrFjernet ? 0 : beregnetGebyr");
    expect(src).toContain("booking.outsideHoursFeeWaived = true");
  });

  it("skriver i loggen, at gebyret blev fjernet", () => {
    expect(src).toContain("Gebyr for andre ind-/udleveringstider fjernet");
  });

  it("fakturaen viser frie linjer og gebyret som egne linjer", () => {
    expect(faktura).toContain("standardLinjer(booking, total)");
    expect(faktura).toMatch(/item\?\.custom/);
  });
});
