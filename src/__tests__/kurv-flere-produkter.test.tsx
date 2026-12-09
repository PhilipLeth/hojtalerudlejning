/**
 * Frederiks mail 9. dec 2026: "svært at handle flere produkter uden at de
 * forsvinder", og totalen passede ikke. To årsager:
 *
 * 1. Chippen med produktnavnet på datotrinnet sender tilbage til
 *    produktvalget, og dér BYTTEDE et klik produktet ud i stedet for at lægge
 *    til. Fem varer i kurven blev til én.
 * 2. Prislinjen under kalenderen viste hovedproduktets pris, uanset hvad der
 *    ellers lå i kurven, og flyttede sig ikke ved − antal +.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import BookingFlow from "@/components/BookingFlow";
import { catalogPrice } from "@/lib/products";
import { outsideFeeLabel } from "@/lib/bookingPolicy";
import { vælgDatoer } from "./vaelgDatoer";

beforeEach(() => {
  global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({
    inventory: { soundboks: 4, thumpgo: 4, lys: 3, rog: 3 }, booked: {}, blocked_dates: [],
  }) });
});
afterEach(() => window.history.pushState({}, "", "/"));

async function start(id: string, locale: "da" | "en" = "da") {
  window.history.pushState({}, "", `/book?product=${id}`);
  render(<BookingFlow variant="page" locale={locale} />);
  await screen.findByRole("heading", { name: locale === "en" ? "Choose dates" : "Vælg datoer" });
}
const kurv = () => screen.getByRole("group", { name: "Din kurv" });
/** Chippen øverst på datotrinnet, den med produktnavnet og blyanten */
const chip = (navn: string) => screen.getByText(navn, { selector: "button" });
const prislinje = () => screen.getByText(/hele lejeperioden/).parentElement!.textContent ?? "";

describe("Flere produkter via produktvalget", () => {
  it("beholder det første produkt, når man vælger endnu et på trin 1", async () => {
    await start("soundboks");
    fireEvent.click(chip("Soundboks 4"));
    await screen.findByRole("heading", { name: "Vælg højtalere" });
    // Kurven står også her, så det første ikke ser ud til at være væk
    expect(within(kurv()).getByText(/Soundboks 4/)).toBeInTheDocument();

    fireEvent.click(screen.getAllByText("Mackie Thump GO")[0].closest("button")!);
    await screen.findByRole("heading", { name: "Vælg datoer" });
    expect(within(kurv()).getByText(/Soundboks 4/)).toBeInTheDocument();
    expect(within(kurv()).getByText(/Mackie Thump GO/)).toBeInTheDocument();
  }, 20000);

  it("samme produkt igen giver ikke en dublet", async () => {
    await start("soundboks");
    fireEvent.click(chip("Soundboks 4"));
    await screen.findByRole("heading", { name: "Vælg højtalere" });
    // Kurven står øverst på trin 1, så det første "Soundboks 4" er dens linje; kortet er det i en knap
    const kort = screen.getAllByText("Soundboks 4").map((el) => el.closest("button")).find(Boolean)!;
    fireEvent.click(kort);
    await screen.findByRole("heading", { name: "Vælg datoer" });
    expect(within(kurv()).getAllByText(/Soundboks 4/)).toHaveLength(1);
    expect(within(kurv()).getByText(`${catalogPrice("soundboks")} kr`)).toBeInTheDocument();
  }, 20000);

  it("'Kun røg' lægger til i stedet for at tømme kurven", async () => {
    await start("soundboks");
    fireEvent.click(chip("Soundboks 4"));
    await screen.findByRole("heading", { name: "Vælg højtalere" });
    fireEvent.click(screen.getAllByText("Røgmaskine")[0].closest("button")!);
    await screen.findByRole("heading", { name: "Vælg datoer" });
    expect(within(kurv()).getByText(/Soundboks 4/)).toBeInTheDocument();
    expect(within(kurv()).getByText(/Røgmaskine/)).toBeInTheDocument();
  }, 20000);

  it("'Tilbage til datoerne' fører tilbage uden at røre kurven", async () => {
    await start("soundboks");
    fireEvent.click(chip("Soundboks 4"));
    await screen.findByRole("heading", { name: "Vælg højtalere" });
    fireEvent.click(screen.getByRole("button", { name: "Tilbage til datoerne" }));
    await screen.findByRole("heading", { name: "Vælg datoer" });
    expect(within(kurv()).getByText(/Soundboks 4/)).toBeInTheDocument();
  }, 20000);
});

describe("Prislinjen på datotrinnet", () => {
  it("regner hele kurven med og følger antallet", async () => {
    await start("soundboks");
    fireEvent.click(screen.getByLabelText("Én mere"));
    expect(vælgDatoer()).toBe(true);
    expect(prislinje()).toContain(`${2 * catalogPrice("soundboks")} kr`);
    fireEvent.click(screen.getByLabelText("Én færre"));
    expect(prislinje()).toContain(`${catalogPrice("soundboks")} kr`);
    expect(prislinje()).not.toContain(`${2 * catalogPrice("soundboks")} kr`);
  }, 20000);

  it("tæller to forskellige produkter sammen", async () => {
    await start("soundboks");
    fireEvent.click(chip("Soundboks 4"));
    await screen.findByRole("heading", { name: "Vælg højtalere" });
    fireEvent.click(screen.getAllByText("Mackie Thump GO")[0].closest("button")!);
    await screen.findByRole("heading", { name: "Vælg datoer" });
    expect(vælgDatoer()).toBe(true);
    expect(prislinje()).toContain(`${catalogPrice("soundboks") + catalogPrice("thumpgo")} kr`);
  }, 20000);

  it("står der også, når kurven kun har tilvalg", async () => {
    await start("rog");
    expect(vælgDatoer()).toBe(true);
    expect(prislinje()).toContain(`${catalogPrice("rog")} kr`);
  }, 20000);

  /**
   * Fredag er en gul dato (aftale uden for de faste tider, 200 kr), og det
   * beløb hører ikke hjemme i varernes pris: så ligner 795 kr for en Soundboks
   * en regnefejl. Gebyret står for sig, og totalen under.
   */
  it("holder gebyret for gule datoer adskilt fra varernes pris", async () => {
    await start("soundboks");
    expect(vælgDatoer()).toBe(true);
    expect(prislinje()).toContain(`${catalogPrice("soundboks")} kr`);
    const gebyr = screen.getByText(outsideFeeLabel("da")).parentElement!.textContent ?? "";
    expect(gebyr).toMatch(/200 kr/);
    const ialt = screen.getByText("Total", { selector: "span" }).parentElement!.textContent ?? "";
    expect(ialt).toContain(`${catalogPrice("soundboks") + 200} kr`);
  }, 20000);

  it("virker på engelsk", async () => {
    await start("soundboks", "en");
    fireEvent.click(screen.getByLabelText("One more"));
    expect(vælgDatoer()).toBe(true);
    const linje = screen.getByText(/whole rental/).parentElement!.textContent ?? "";
    expect(linje).toContain(`${2 * catalogPrice("soundboks")} kr`);
  }, 20000);
});
