"use client";
import { DJ_ID, DJ_DEFAULT, priceDj, djLabel, djHoursFromRange, rangeFromHours, isDjGear, isDjLight, requireDjGear, type DjHours } from "@/lib/dj";
import HandoverPicker from "./HandoverPicker";
import { handoverFee, minimumOrderError, orderDelivery, outsideFeeLabel } from "@/lib/bookingPolicy";
import DjGearPicker from "./DjGearPicker";
import DjHoursPicker from "./DjHoursPicker";
import DjLightsPicker from "./DjLightsPicker";

import { useState, useMemo, useEffect, useCallback, useRef, FormEvent } from "react";
import Link from "next/link";
import { rapporterFejl } from "@/lib/errorReport";
import { type Locale, t } from "@/lib/i18n";
import { localizedHref } from "@/lib/enPages";

import { periodePris, harPeriodePris, periodeNavn } from "@/lib/periodePriser";
import { dayMultiplier, isSummerSale, applyDiscount, deliveryDirections, isInternalAddon, isServiceAddon, bundleIncludesDelivery, DELIVERY_ADDON_IDS, STROEM_ADDON_IDS } from "@/lib/products";
import { useProducts } from "@/lib/useProducts";
import { kurvFraTilbud, type Tilbud } from "@/lib/tilbud";
import { trackBookingFormStart, trackPurchase } from "@/lib/analytics";
import CapacityBadge, { capacityLevel } from "@/components/CapacityBadge";
import AdresseInput from "@/components/AdresseInput";
import { loadStripe } from "@stripe/stripe-js";
import { thumbSrcSet, THUMB_IMAGE_SIZES } from "@/lib/imageSrcSet";
import { useSiteSettings } from "@/lib/useSiteSettings";
import {
  defaultTimeSlot,
  formatDateLine,
  formatBookingDateLine,
  formatOneLine,
  formatSentence,
  formatShortDate,
  hoursForDate,
  isBeforeEarliestPickup,
  timeSlots,
  upcomingExceptions,
  type OpeningHours,
  type TimeSlotId,
  aktivEarliestPickup,
} from "@/lib/openingHours";

/* ───── Helpers ───── */

function dateKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function diffDays(a: Date, b: Date) {
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

function isSameDay(a: Date, b: Date) {
  return dateKey(a) === dateKey(b);
}

/* ───── Availability ───── */

interface AvailabilityData {
  inventory: Record<string, number>;
  booked: Record<string, number>;
  blocked_dates: Array<{ date: string; reason: string; products: string[] }>;
}

function getRemaining(avail: AvailabilityData | null, product: string): number {
  if (!avail) return 999; // Unknown = assume available
  const total = avail.inventory[product] ?? 0;
  const used = avail.booked[product] ?? 0;
  return Math.max(0, total - used);
}

function isBlockedForProduct(avail: AvailabilityData | null, product: string): boolean {
  if (!avail) return false;
  return avail.blocked_dates.some(
    (b) => b.products.length === 0 || b.products.includes(product)
  );
}

/* ───── Antal i kurven ───── */

/**
 * − antal + : lej flere enheder af samme produkt på én ordre.
 * Uden onPlus er + slået fra, der er ikke flere ledige i perioden.
 */
function AntalVælger({ antal, onMinus, onPlus, locale }: {
  antal: number;
  onMinus: () => void;
  onPlus?: () => void;
  locale: Locale;
}) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        onClick={onMinus}
        aria-label={locale === "en" ? "One less" : "Én færre"}
        className="flex h-10 w-10 items-center justify-center rounded-md border border-white/15 text-white/60 transition hover:border-white/40 hover:text-white"
      >
        −
      </button>
      <span className="w-5 text-center text-sm text-white/70 tabular-nums">{antal}</span>
      <button
        type="button"
        onClick={onPlus}
        disabled={!onPlus}
        aria-label={locale === "en" ? "One more" : "Én mere"}
        title={onPlus ? undefined : locale === "en" ? "No more available in the selected period" : "Ikke flere ledige i den valgte periode"}
        className="flex h-10 w-10 items-center justify-center rounded-md border border-white/15 text-white/60 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
      >
        +
      </button>
    </span>
  );
}

/* ───── Mini Calendar ───── */

function MiniCalendar({
  pickupDate,
  returnDate,
  onSelectDate,
  locale = "da",
  hours,
}: {
  pickupDate: Date | null;
  returnDate: Date | null;
  onSelectDate: (d: Date) => void;
  locale?: Locale;
  /** Åbningstider fra /admin/indstillinger, styrer hvad man kan vælge */
  hours: OpeningHours;
}) {
  const s = t[locale].booking;
  const [viewMonth, setViewMonth] = useState(() => {
    const now = new Date();
    const denneMåned = new Date(now.getFullYear(), now.getMonth(), 1);
    // Spærrer vi frem til en dato i næste måned, er det den måned kunden skal
    // se, ellers åbner kalenderen på en måned hvor alt er gråt
    const spærre = aktivEarliestPickup(hours);
    if (spærre) {
      const første = new Date(`${spærre}T12:00:00Z`);
      const førsteMåned = new Date(første.getUTCFullYear(), første.getUTCMonth(), 1);
      if (førsteMåned > denneMåned) return førsteMåned;
    }
    return denneMåned;
  });

  const today = useMemo(() => {
    const td = new Date();
    td.setHours(0, 0, 0, 0);
    return td;
  }, []);

  const daysInMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 0).getDate();
  const firstDayOfWeek = (new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1).getDay() + 6) % 7;

  const cells: (Date | null)[] = [];
  for (let i = 0; i < firstDayOfWeek; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(new Date(viewMonth.getFullYear(), viewMonth.getMonth(), d));
  }

  return (
    <div className="glass rounded-2xl p-4">
      <div className="flex items-center justify-between mb-3">
        <button type="button" aria-label={locale === "en" ? "Previous month" : "Forrige måned"} onClick={() => setViewMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))} className="rounded-lg p-2 hover:bg-white/10 transition">
          <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M15 19l-7-7 7-7" /></svg>
        </button>
        <span className="font-semibold">
          {s.monthNames[viewMonth.getMonth()]} {viewMonth.getFullYear()}
        </span>
        <button type="button" aria-label={locale === "en" ? "Next month" : "Næste måned"} onClick={() => setViewMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))} className="rounded-lg p-2 hover:bg-white/10 transition">
          <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg>
        </button>
      </div>

      <div className="grid grid-cols-7 text-center text-xs text-white/30 mb-1">
        {s.dayNamesShort.map((d) => (
          <div key={d} className="py-1">{d}</div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-0.5">
        {cells.map((date, i) => {
          if (!date) return <div key={`e${i}`} />;
          const iso = dateKey(date);
          const isPast = date < today;
          // Startdatoen kan ikke ligge før den dato admin har åbnet fra. Er
          // afhentningen valgt, er næste klik en returdato, den ligger altid
          // efter afhentningen og rammes derfor ikke.
          const vælgerAfhentning = !pickupDate || !!returnDate;
          const isTooEarly = vælgerAfhentning && isBeforeEarliestPickup(hours, iso);
          const isPickup = pickupDate && isSameDay(date, pickupDate);
          const isReturn = returnDate && isSameDay(date, returnDate);
          const isInRange = pickupDate && returnDate && date > pickupDate && date < returnDate;
          const isTooFar = pickupDate && !returnDate && diffDays(pickupDate, date) > 5;
          // Åbningstiderne for netop denne dato, en særlig dato slår ugedagen ud
          const resolved = hoursForDate(hours, iso);
          // Kun når admin har slået "kun åbne dage" til, spærrer en lukket dag
          const isClosed = hours.onlyOpenDays && resolved.closed;
          const disabled = isPast || isTooEarly || !!isTooFar || isClosed;
          const label = formatBookingDateLine(hours, iso, locale);
          const title = resolved.exception?.note ? `${label}, ${resolved.exception.note}` : label;

          return (
            <button
              type="button"
              key={iso}
              disabled={disabled}
              onClick={() => onSelectDate(date)}
              title={title}
              aria-label={`${date.getDate()}. ${s.monthNames[date.getMonth()]}, ${title}`}
              aria-pressed={!!(isPickup || isReturn)}
              className={`
                relative h-11 rounded-lg text-sm font-medium transition
                ${disabled ? "text-white/15 cursor-not-allowed" : resolved.closed ? "bg-amber-100 text-amber-950 hover:bg-amber-200" : "bg-emerald-100 text-emerald-950 hover:bg-emerald-200"}
                ${isPickup || isReturn ? "ring-2 ring-inset ring-blue-700 font-bold" : isInRange ? "ring-1 ring-inset ring-blue-300" : ""}
              `}
            >
              {date.getDate()}
            </button>
          );
        })}
      </div>

      <div className="mt-4 space-y-2 text-xs text-slate-700">
        <p className="font-semibold">{locale === "en" ? "When collecting and returning it yourself:" : "Når du henter og afleverer selv:"}</p>
        <p className="flex items-center gap-2"><span aria-hidden="true" className="h-3 w-3 shrink-0 rounded bg-emerald-200 border border-emerald-600" />{locale === "en" ? "Green: scheduled time, no fee" : "Grøn: fast tidspunkt uden gebyr"}</p>
        {!hours.onlyOpenDays && <p className="flex items-center gap-2"><span aria-hidden="true" className="h-3 w-3 shrink-0 rounded bg-amber-200 border border-amber-600" />{locale === "en" ? "Yellow: by arrangement, DKK 200 per pickup or return" : "Gul: efter aftale, 200 kr pr. ind- eller udlevering"}</p>}
        <p>{formatSentence(hours, locale)} {!hours.onlyOpenDays && (locale === "en" ? "Other times must be confirmed with us. Two separate appointments cost DKK 400 in total. Delivery is chosen in the next step." : "Andre tidspunkter skal bekræftes med os. To særskilte aftaler koster i alt 400 kr. Levering vælges i næste trin.")}</p>
      </div>

      {/* Hvad gælder på de valgte datoer, inkl. særlige åbninger som 30. dec */}
      <SelectedDayHours hours={hours} pickupDate={pickupDate} returnDate={returnDate} locale={locale} />

      {/* Hvorfor de første dage er grå, ellers ligner det en fejl i kalenderen */}
      {aktivEarliestPickup(hours) && (
        <div className="mt-3 flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-xs text-white/60">
          <svg className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 8v5l3 2" /></svg>
          {s.earliestStart.replace("{date}", formatShortDate(aktivEarliestPickup(hours), locale))}
        </div>
      )}

      {/*
        Her stod "Få anlæg tilbage de næste weekender, book hurtigt" — på hver
        dato, for hvert produkt, uanset lageret. Kalenderen kender ikke
        ledigheden (MiniCalendar får kun datoer og åbningstider), så påstanden
        var ikke bundet til noget. Vælger kunden så en dato og ser at alt er
        ledigt, er det tydeligt, at den var opfundet.

        Den rigtige knaphed står allerede på produktsiden, hvor den er regnet
        ud af lageret (WeekendLedighed). Her står i stedet det, kunden faktisk
        spørger om ved en kalender: hvad lejeperioden koster.
      */}
      <div className="mt-3 flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-xs text-white/60">
        <span className="flex h-2 w-2 shrink-0 rounded-full bg-brand-400" />
        {s.calendarNote}
      </div>
    </div>
  );
}

/**
 * Åbningstiderne for de datoer kunden har valgt.
 *
 * Uden dette er kalenderen tavs om hvornår man egentlig kan hente. Er datoen en
 * særlig åbning (fx 30. december), står noten med, så det er tydeligt hvorfor
 * en tirsdag pludselig er mulig.
 */
function SelectedDayHours({ hours, pickupDate, returnDate, locale = "da", whenEmpty = "hide" }: {
  hours: OpeningHours;
  pickupDate: Date | null;
  returnDate: Date | null;
  locale?: Locale;
  /**
   * Hvad der sker uden valgte datoer. Under kalenderen: ingenting, man er ved
   * at vælge dem. I kørselsfeltet: de almindelige åbningstider, så feltet
   * aldrig står tomt om hvornår man kan hente.
   */
  whenEmpty?: "hide" | "sentence";
}) {
  const rows: Array<{ key: string; label: string; iso: string }> = [];
  if (pickupDate) rows.push({ key: "pickup", label: locale === "en" ? "Pickup" : "Afhentning", iso: dateKey(pickupDate) });
  if (returnDate) rows.push({ key: "return", label: locale === "en" ? "Return" : "Aflevering", iso: dateKey(returnDate) });
  if (rows.length === 0) {
    if (whenEmpty === "hide") return null;
    const sætning = formatSentence(hours, locale);
    if (!sætning) return null;
    return (
      <div className="mt-3 space-y-1 rounded-lg bg-white/5 px-3 py-2 text-xs">
        <p className="text-brand-300">{sætning}</p>
      </div>
    );
  }

  return (
    <div className="mt-3 space-y-1 rounded-lg bg-white/5 px-3 py-2 text-xs">
      {rows.map((row) => {
        const resolved = hoursForDate(hours, row.iso);
        const note = resolved.exception?.note;
        return (
          <div key={row.key} className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-white/40">{row.label}:</span>
            <span className={resolved.closed ? "text-white/50" : "text-brand-300"}>
              {formatBookingDateLine(hours, row.iso, locale)}
            </span>
            {resolved.closed && (
              <span className="text-white/40">
                {locale === "en" ? " time must be confirmed with us" : " tidspunktet skal bekræftes med os"}
              </span>
            )}
            {note && <span className="text-brand-400">· {note}</span>}
          </div>
        );
      })}
    </div>
  );
}

/* ───── Hvornår henter du? ───── */

/**
 * Hvornår på dagen kunden vil mødes.
 *
 * Tre knapper, alle inden for åbningstiden, og "ved jeg ikke endnu" er valgt på
 * forhånd: intet af det koster noget, så vi lægger ikke kunden et svar i munden
 * og bruger ikke et klik på det. Vælger han selv, ved vi hvornår han kommer.
 *
 * Er der intet at spørge om, en lukket dag, eller en åbningstid der er for
 * kort til to halvdele, er der ingen knapper.
 */
function TimeSlotPicker({
  hours,
  date,
  value,
  onChange,
  label,
  hint,
  locale = "da",
}: {
  hours: OpeningHours;
  date: Date;
  value: TimeSlotId;
  onChange: (id: TimeSlotId) => void;
  label: string;
  /** Linjen under knapperne når vi selv aftaler tidspunktet bagefter */
  hint: string;
  locale?: Locale;
}) {
  const slots = timeSlots(hours, dateKey(date), locale);
  if (slots.length === 0) return null;
  const valgt = slots.some((sl) => sl.id === value) ? value : slots[0].id;

  return (
    <div className="mt-2.5">
      <p className="text-xs text-white/40">{label}</p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {slots.map((sl) => (
          <button
            key={sl.id}
            type="button"
            aria-pressed={sl.id === valgt}
            onClick={() => onChange(sl.id)}
            className={`rounded-lg border px-2.5 py-1.5 text-xs transition ${
              sl.id === valgt
                ? "border-brand-500 bg-brand-500/15 text-brand-300"
                : "border-white/10 text-white/60 hover:border-white/25"
            }`}
          >
            {sl.label}
            {sl.window && <span className="mt-0.5 block text-[11px] text-white/35">{sl.window}</span>}
          </button>
        ))}
      </div>
      {valgt === "unknown" && <p className="mt-1.5 text-xs text-white/30">{hint}</p>}
    </div>
  );
}

/* ───── Pickup Info ───── */

function PickupInfo({ locale = "da" }: { locale?: Locale }) {
  const s = t[locale].booking;
  const { hours, pickupAddress } = useSiteSettings();
  const today = dateKey(new Date());
  const særlige = upcomingExceptions(hours, today, 120).filter((e) => !e.closed);
  const linje = formatOneLine(hours, locale);
  return (
    <div className="glass rounded-2xl p-5 text-sm">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 rounded-lg bg-brand-500/15 p-2 text-brand-400">
          <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
          </svg>
        </div>
        <div>
          <p className="font-medium text-white">
            {locale === "en" ? "Pickup at" : "Hent på"} {pickupAddress}
          </p>
          <p className="mt-1 text-white/40">
            {s.pickupDesc}
            <br />
            {s.pickupDesc2}
          </p>
          {linje && (
            <p className="mt-2 text-white/60">
              <span className="text-white/40">{locale === "en" ? "Opening hours" : "Åbningstider"}:</span> {linje}
            </p>
          )}
          {/* Ekstra åbninger, fx 30. december op til nytår */}
          {særlige.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-brand-300">
              {særlige.map((e) => (
                <li key={e.date}>
                  {formatDateLine(hours, e.date, locale)}
                  {e.note ? ` · ${e.note}` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

/* ───── Levering & afhentning ─────
   To selvstændige ture: 495 kr. for én vej, 795 kr. for begge. Ligger som
   sit eget felt (ikke bare endnu en tilvalgs-række), fordi det er ordrens
   dyreste tilvalg og tidligere blev overset. */

function DeliveryPicker({
  options,
  value,
  onSelect,
  address,
  onAddressChange,
  addressMissing,
  pickupDate,
  returnDate,
  included = false,
  includedDesc,
  locale = "da",
}: {
  options: Array<{ id: string; label: string; desc: string; price: number }>;
  value: string | null;
  onSelect: (id: string | null) => void;
  /** Kørslen er en del af pakken, vis den som låst i stedet for som et valg */
  included?: boolean;
  includedDesc?: string;
  address: string;
  onAddressChange: (v: string) => void;
  addressMissing: boolean;
  /** Datoerne fra trin 2, henter kunden selv, skal åbningstiderne for netop
      de dage stå her, ikke kun ovre ved kalenderen */
  pickupDate: Date | null;
  returnDate: Date | null;
  locale?: Locale;
}) {
  const s = t[locale].booking;
  if (options.length === 0) return null;

  const { hours, pickupAddress } = useSiteSettings();
  const selfLabel = locale === "en" ? "I pick up and return it myself" : "Jeg henter og afleverer selv";
  const selfDesc = pickupAddress;

  const rows: Array<{ id: string | null; label: string; desc: string; price: number }> = included
    ? [{ id: value, label: s.deliveryIncludedLabel, desc: includedDesc ?? s.deliveryIncludedDesc, price: 0 }]
    : [{ id: null, label: selfLabel, desc: selfDesc, price: 0 }, ...options];

  return (
    <div className="glass rounded-2xl p-4">
      <div className="mb-1 flex items-center gap-2">
        <svg className="h-5 w-5 text-brand-400" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-6" />
        </svg>
        <h3 className="text-base font-semibold">{s.deliveryTitle}</h3>
      </div>
      {!included && <p className="mb-3 text-xs text-white/40">{s.deliveryDesc}</p>}

      <div className="space-y-2">
        {rows.map((o) => {
          const selected = value === o.id;
          return (
            <div key={o.id ?? "selv"}>
              <button
                type="button"
                disabled={included}
                aria-disabled={included || undefined}
                onClick={() => !included && onSelect(o.id)}
                className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition active:scale-[0.99] ${
                  selected ? "border-brand-500 bg-brand-500/10" : "border-white/10 bg-white/[0.03] hover:border-white/25"
                }`}
              >
                <div
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
                    selected ? "border-brand-500 bg-brand-500" : "border-white/20 bg-white/5"
                  }`}
                >
                  {selected && <span className="h-2 w-2 rounded-full bg-black" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{o.label}</p>
                  <p className="text-xs text-white/40">{o.desc}</p>
                </div>
                <p className={`shrink-0 text-sm font-bold ${o.price ? "text-brand-400" : "text-white/40"}`}>
                  {included ? s.deliveryIncluded : o.price ? `+${o.price},-` : s.deliveryFree}
                </p>
              </button>
              {/* Henter kunden selv, skal det stå her hvornår døren er åben
                  for netop de datoer der er valgt, ikke som en generel liste */}
              {o.id === null && selected && (
                <SelectedDayHours
                  hours={hours}
                  pickupDate={pickupDate}
                  returnDate={returnDate}
                  locale={locale}
                  whenEmpty="sentence"
                />
              )}
            </div>
          );
        })}
      </div>

      {value && (
        <div className="pt-3">
          <label className="mb-1 block text-xs text-white/50">{s.deliveryAddressLabel}</label>
          <AdresseInput
            value={address}
            onChange={onAddressChange}
            placeholder={s.deliveryPlaceholder}
            invalid={addressMissing}
            locale={locale}
          />
          {addressMissing && <p className="mt-1 text-xs text-red-400">{s.deliveryAddressRequired}</p>}
        </div>
      )}
    </div>
  );
}

/* ───── Light Bar ───── */

function LightBar() {
  return (
    <div className="pointer-events-none fixed top-0 left-0 right-0 z-10 h-1.5 overflow-hidden">
      <div className="h-full w-full animate-light-bar bg-gradient-to-r from-transparent via-brand-400/80 to-transparent" />
    </div>
  );
}

/* ───── Component ───── */

interface KvitteringData {
  nr: string;
  oprettet: string;
  navn: string;
  email: string;
  telefon: string;
  periode: string;
  sted: string;
  linjer: Array<{ label: string; value: string }>;
  total: number;
  betaling: "online" | "pickup";
}

const KVITTERING_NØGLE = "booking_kvittering_";
/**
 * Kurven i kundens egen browser. Produktsiderne sender til /book med en rigtig
 * sideindlæsning (og kunden opdaterer, åbner et nyt faneblad, kommer tilbage
 * fra Google), og så er al React-state væk. Uden det her stod kunden med en
 * tom kurv, hver gang han gik fra ét produkt til det næste.
 */
const KURV_NØGLE = "booking_kurv";
/** En gemt kurv ældre end tre dage tages ikke frem igen, festen er nok en anden */
const KURV_LEVETID_MS = 3 * 24 * 60 * 60 * 1000;
interface GemtKurv {
  v: 1;
  gemt: number;
  cartItems: { productId: string; name: string; price: number; dj?: DjHours }[];
  speaker: string | null;
  selectedAddons: string[];
  djHours: DjHours;
  lydmandTimer: number;
  lydmandFra: string;
  lydmandTil: string;
  pickupDate: string | null;
  returnDate: string | null;
  pickupSlot: TimeSlotId;
  returnSlot: TimeSlotId;
  deliveryAddress: string;
  step: number;
}

/**
 * Rækkefølgen tilvalgene vises i, de fem første er dem, folk faktisk tilføjer
 * til en fest. Resten er ikke væk, men foldet sammen: en liste på otte plus
 * seks krydssalg bliver ikke læst, den bliver scrollet forbi.
 */
/*
 * Rækkefølgen følger arkets "Ved chek"-kolonne, der siger hvad der skal
 * tilbydes under hvad: subwooferen står ved alle tre højtalerpakker, den
 * enkelte lyseffekt og lysbaren ved de små, og det ekstra batteri ved
 * Soundboksen.
 */
const TILVALG_RELEVANS = ["lys", "rog", "stativer", "stativ_enkelt", "subwoofer", "lyseffekt", "mikrofon", "mikrofon_kabel", "lydmand", "batteri", "mixer_stor", "mikrofonstativ"];
/**
 * Syv og ikke fem: arkets teknikertime er en af varerne i afsnit 0, kunden
 * skal tage stilling til, og den lå bag "Vis alle tilvalg". Den står sidst af
 * de synlige — et tilbud til den, der helst ikke vil røre noget selv, ikke
 * det første man skal skræmmes af. Subwooferen kom til af samme grund, og de
 * to må ikke skubbe lyseffekten og mikrofonen ud, som arket også peger på.
 */
const ANTAL_SYNLIGE_TILVALG = 7;

/**
 * Tidsvalget på dagen (før 12 / efter 12) er sat på pause 13. sept 2026.
 * Frederik: det er ét valg mere at tage stilling til. Koden bliver stående,
 * så det kan tændes igen; imens sendes "unknown", og tidspunktet aftales i
 * SMS'en dagen før.
 */
export const TIDSVALG_AKTIVT = false;

/**
 * Lydmand: antallet i bookingen ER timerne. Start og slut er valgfrit, er
 * begge sat, regnes timerne ud af dem, så kunden ikke skal gøre det selv.
 */
const LYDMAND_ID = "lydmand";
const LYDMAND_STANDARD_TIMER = 4;
const LYDMAND_MAX_TIMER = 12;

/** Timer mellem to klokkeslæt ("18:00" → "22:30"): rundet op, mindst 1. null når de ikke duer */
export function timerMellem(fra: string, til: string): number | null {
  const min = (t: string) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(t);
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  };
  const a = min(fra);
  const b = min(til);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  let diff = b - a;
  if (diff === 0) return null; // samme klokkeslæt er ikke et tidsrum
  if (diff < 0) diff += 24 * 60; // hen over midnat: 20–02 er seks timer
  return Math.min(LYDMAND_MAX_TIMER, Math.max(1, Math.ceil(diff / 60)));
}

/** "kl. 18–22.30" på dansk, "18:00–22:30" på engelsk */
function tidsrumTekst(fra: string, til: string, locale: Locale): string {
  if (locale === "en") return `${fra}–${til}`;
  const f = (t: string) => t.replace(/:00$/, "").replace(":", ".");
  return `kl. ${f(fra)}–${f(til)}`;
}


/**
 * Print af kvitteringen.
 *
 * Sitet er mørkt; en kvittering trykt hvid-på-sort er ulæselig og tømmer en
 * blækpatron. Derfor skjules alt andet, og kvitteringen sættes til sort på
 * hvidt, mens den er på papir.
 */
const PRINT_CSS = `
@media print {
  body * { visibility: hidden !important; }
  #kvittering, #kvittering * { visibility: visible !important; }
  #kvittering {
    position: absolute !important; left: 0; top: 0; width: 100%;
    max-width: none !important; padding: 0 !important;
    color: #111 !important; background: #fff !important;
  }
  #kvittering * { color: #111 !important; background: transparent !important; border-color: #ccc !important; }
  #kvittering img, .no-print { display: none !important; }
}
`;

/**
 * Kvitteringen genskabt fra det, der blev gemt i browseren, det man ser, hvis
 * man opdaterer siden eller vender tilbage til bogmærket.
 */
function Kvitteringsside({
  data,
  locale,
  s,
}: {
  data: KvitteringData;
  locale: "da" | "en";
  /** Oversættelserne, som resten af flowet bruger dem, dansk eller engelsk */
  s: (typeof t)["da"]["booking"] | (typeof t)["en"]["booking"];
}) {
  const dato = new Date(data.oprettet).toLocaleString(locale === "en" ? "en-GB" : "da-DK", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <section className="relative z-20 mx-auto max-w-lg px-4 py-16">
      <div id="kvittering">
        <style>{PRINT_CSS}</style>
        <h2 className="text-2xl font-bold">{s.successTitle}</h2>
        <p className="mt-1 text-sm text-white/50">
          {s.orderNumber} <span className="font-mono text-white/80">{data.nr}</span> · {dato}
        </p>

        <p className="mt-4 rounded-xl bg-amber-500/10 px-4 py-3 text-sm text-amber-200/90">
          <strong>{s.notFinalTitle}</strong> {s.notFinalBody}
        </p>

        <div className="glass mt-5 rounded-2xl p-5 text-sm">
          <div className="text-white/70">{data.periode}</div>
          <div className="mt-1 text-white/70">{data.sted}</div>
          <div className="mt-1 text-white/70">
            {data.navn} &middot; {data.telefon} &middot; {data.email}
          </div>

          <div className="mt-4 space-y-1.5 border-t border-white/10 pt-3">
            {data.linjer.map((l, i) => (
              <div key={i} className="flex justify-between">
                <span className="text-white/50">{l.label}</span>
                <span className="text-white/70">{l.value}</span>
              </div>
            ))}
          </div>

          <div className="mt-3 flex justify-between border-t border-white/10 pt-3 text-lg font-bold">
            <span>{s.total}</span>
            <span className="text-brand-400">{data.total} kr</span>
          </div>
          <p className="mt-1 text-xs text-white/40">
            {data.betaling === "online" ? s.paidOnlineNote : s.payAtPickupNote}
          </p>
        </div>

        <div className="no-print mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-xl border border-white/15 px-4 py-2 text-sm text-white/60 transition hover:border-white/30 hover:text-white"
          >
            {s.printReceipt}
          </button>
          {/* Bogmærket må ikke spærre for at leje igen */}
          <a
            href={locale === "en" ? "/en" : "/"}
            className="rounded-xl px-4 py-2 text-sm text-white/40 underline underline-offset-2 transition hover:text-white/70"
          >
            {s.newBooking}
          </a>
        </div>
      </div>
    </section>
  );
}

export default function BookingFlow({
  locale = "da",
  variant = "inline",
  onSummaryChange,
  urlTick = 0,
}: {
  locale?: Locale;
  variant?: "inline" | "drawer" | "page";
  /** Kurv-summary til drawer-fanen: antal produkter + total */
  onSummaryChange?: (summary: { count: number; total: number }) => void;
  /** Bumpes når URL ændres (soft-nav) så ?product= preselectes igen */
  urlTick?: number;
}) {
  const inDrawer = variant === "drawer" || variant === "page";
  const s = t[locale].booking;

  // Åbningstider fra /admin/indstillinger: hvad kalenderen viser, og, hvis
  // admin har slået det til, hvilke datoer der kan vælges
  const { hours } = useSiteSettings();

  // Live catalog (admin-editable) localized for the current locale
  const catalog = useProducts();
  const speakers = useMemo(
    () => catalog.speakers.map((sd) => ({ ...sd, ...sd[locale] })),
    [catalog.speakers, locale]
  );
  // Interne varer (lydmand, faktureringsgebyr) lægges på fra admin, ikke her
  const addons = useMemo(
    () => catalog.addons.filter((ad) => !isInternalAddon(ad)).map((ad) => ({ ...ad, ...ad[locale] })),
    [catalog.addons, locale]
  );
  const rentalProducts = catalog.rentalProducts;
  const lysAddon = addons.find((a) => a.id === "lys");
  const rogAddon = addons.find((a) => a.id === "rog");

  // Multi-product cart: items added before the current selection
  interface CartItem {
    dj?: DjHours;
    productId: string;
    name: string;
    price: number;
  }
  const [cartItems, setCartItems] = useState<CartItem[]>([]);

  const [step, setStep] = useState(1);
  const [addonSearch, setAddonSearch] = useState("");
  /** Er hele tilvalgslisten foldet ud? Som udgangspunkt vises kun de fem øverste */
  const [visAlleTilvalg, setVisAlleTilvalg] = useState(false);
  const [speaker, setSpeaker] = useState<string | null>(null);
  // Afhentningsadressen bruges på kvitteringen. Den manglede her, så hele
  // bekræftelsesskærmen kastede en ReferenceError, når kunden havde bestilt:
  // ordren blev gemt og mailen sendt, men kunden så et brud og bestilte igen.
  const { pickupAddress } = useSiteSettings();
  const [pickupDate, setPickupDate] = useState<Date | null>(null);
  const [returnDate, setReturnDate] = useState<Date | null>(null);
  /*
   * Hvornår på dagen kunden vil mødes. Altid inden for åbningstiden, vi møder
   * ikke uden for den, så valget koster ingenting og er ikke påkrævet.
   */
  const [pickupSlot, setPickupSlot] = useState<TimeSlotId>("unknown");
  const [returnSlot, setReturnSlot] = useState<TimeSlotId>("unknown");
  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);
  /* Lydmand: timer som antal, og et valgfrit start/slut der regner timerne ud */
  const [lydmandTimer, setLydmandTimer] = useState(LYDMAND_STANDARD_TIMER);
  const [lydmandFra, setLydmandFra] = useState("");
  const [lydmandTil, setLydmandTil] = useState("");
  const [djHours, setDjHours] = useState<DjHours>(DJ_DEFAULT);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if(q.get("product") !== DJ_ID) return;
    const from = q.get("djFrom");
    const to = q.get("djTo");
    const ranged = from && to ? djHoursFromRange(from, to) : null;
    if (ranged) { setDjHours(ranged); return; }
    if (!q.has("djBefore") || !q.has("djAfter")) return;
    try {
      const parsed = priceDj({ before23: Number(q.get("djBefore")), after23: Number(q.get("djAfter")) });
      setDjHours(rangeFromHours({ before23: parsed.before23, after23: parsed.after23 }));
    } catch { /* Standardvalget beholdes ved ugyldig URL. */ }
  }, [urlTick]);
  const harDj = selectedAddons.includes(DJ_ID);
  const orderHasDj = harDj || cartItems.some(c=>c.productId===DJ_ID);
  const selectedDjGear = isDjGear(speaker) ? speaker! : cartItems.find(c=>isDjGear(c.productId))?.productId;
  function chooseDjGear(id: string) {
    const gear=rentalProducts.find(p=>p.id===id && isDjGear(p.id));
    if(!gear) return;
    if (id === "dj_pakke_stor") setSelectedAddons((prev) => prev.filter((x) => !isDjLight(x)));
    if(isDjGear(speaker)){setSpeaker(id);return;}
    setCartItems(prev=>[...prev.filter(c=>!isDjGear(c.productId)),{productId:gear.id,name:locale==='en'?gear.name_en:gear.name_da,price:isSummerSale()?applyDiscount(gear.price):gear.price}]);
  }
  function chooseDjLight(id: string | null) {
    setSelectedAddons((prev) => {
      const rest = prev.filter((x) => !isDjLight(x));
      return id ? [...rest, id] : rest;
    });
  }
  const selectedDjLight = selectedAddons.find(isDjLight) ?? null;
  function ensureDjGear(id?:string|null) {
    if(selectedDjGear) return;
    const gear=rentalProducts.find(p=>p.id===(isDjGear(id)?id:'dj_pult'));
    if(!gear)return;
    setCartItems(prev=>prev.some(c=>isDjGear(c.productId))?prev:[...prev,{productId:gear.id,name:locale==='en'?gear.name_en:gear.name_da,price:isSummerSale()?applyDiscount(gear.price):gear.price}]);
  }
  const djPris = priceDj(djHours, pickupDate).total;
  const djNavn = djLabel(djHours, locale, pickupDate);
  const harLydmand = selectedAddons.includes(LYDMAND_ID);
  const lydmandAddon = addons.find((a) => a.id === LYDMAND_ID);
  const lydmandFraTil = timerMellem(lydmandFra, lydmandTil);
  const lydmandAntal = lydmandFraTil ?? lydmandTimer;
  const lydmandPris = (lydmandAddon?.price ?? 0) * lydmandAntal;
  /** Linjen som den står på ordren: "Lydmand, 4 timer (kl. 18–22)" */
  const lydmandLabel = (() => {
    const enhed = lydmandAntal === 1 ? s.lydmandHour : s.lydmandHoursWord;
    const base = `${lydmandAddon?.label ?? "Lydmand"}, ${lydmandAntal} ${enhed}`;
    return lydmandFraTil ? `${base} (${tidsrumTekst(lydmandFra, lydmandTil, locale)})` : base;
  })();
  /** Tilvalgets linje og pris som de vises, lydmanden ganges op med timerne */
  // Periodepriser (røg og low fog til Halloween-weekenden) følger lejens
  // datoer. Serveren regner det samme ud i medPeriodePriser(), så kurven og
  // Stripe viser ét tal.
  const pickupDag = pickupDate ? dateKey(pickupDate) : null;
  const returnDag = returnDate ? dateKey(returnDate) : null;
  const periodePrisFor = (id: string) => periodePris(id, pickupDag, returnDag);
  const addonLabel = (a: { id: string; label: string }) => {
    if (a.id === DJ_ID) return djNavn;
    if (a.id === LYDMAND_ID) return lydmandLabel;
    const pp = periodePrisFor(a.id);
    return pp ? periodeNavn(a.label, pp.periode, locale) : a.label;
  };
  const addonPris = (a: { id: string; price: number }) =>
    a.id === DJ_ID ? djPris : a.id === LYDMAND_ID ? lydmandPris : (periodePrisFor(a.id)?.pris ?? a.price);
  // Kurvlinjer bærer deres pris. Skifter datoerne, eller kommer en vare med
  // periodepris ind efter datovalget, sættes linjen om — kun de varer en
  // periode nævner, så DJ, lydmand og tilbudspriser står urørt.
  useEffect(() => {
    setCartItems((prev) => {
      let aendret = false;
      const next = prev.map((ci) => {
        if (!harPeriodePris(ci.productId)) return ci;
        const rp = catalog.rentalProducts.find((p) => p.id === ci.productId);
        const ad = catalog.addons.find((a) => a.id === ci.productId);
        const basisPris = rp?.price ?? ad?.price;
        const basisNavn = rp ? (locale === "en" ? rp.name_en : rp.name_da) : ad ? (locale === "en" ? ad.en.label : ad.da.label) : null;
        if (basisPris === undefined || !basisNavn) return ci;
        const pp = periodePrisFor(ci.productId);
        const price = pp ? pp.pris : basisPris;
        const name = pp ? periodeNavn(basisNavn, pp.periode, locale) : basisNavn;
        if (price === ci.price && name === ci.name) return ci;
        aendret = true;
        return { ...ci, price, name };
      });
      return aendret ? next : prev;
    });
  }, [cartItems, pickupDag, returnDag, catalog.rentalProducts, catalog.addons, locale]);
  const [deliveryAddress, setDeliveryAddress] = useState("");
  /** Adresse-fejlen vises først når man forsøger at gå videre */
  const [showDeliveryError, setShowDeliveryError] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", phone: "", comment: "", company: "" });

  /*
   * Kunden skal ikke skrive navn, mail og telefon igen, hver gang han lejer.
   * Oplysningerne bliver i HANS egen browser, de sendes ingen steder hen, og
   * kommentaren gemmes ikke, fordi den hører til den enkelte fest.
   */
  useEffect(() => {
    try {
      const gemt = localStorage.getItem("booking_kontakt");
      if (!gemt) return;
      const k = JSON.parse(gemt) as Partial<typeof form>;
      setForm((f) => ({
        ...f,
        name: k.name ?? f.name,
        email: k.email ?? f.email,
        phone: k.phone ?? f.phone,
        company: k.company ?? f.company,
      }));
    } catch {
      /* ugyldigt indhold ignoreres */
    }
  }, []);
  // GDPR: markedsføringssamtykke skal være aktivt tilvalg, må ikke være forudkrydset
  const [newsletter, setNewsletter] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [payMethod, setPayMethod] = useState<"pickup" | "online">("online");
  const [couponInput, setCouponInput] = useState("");
  /** Rabatfeltet er foldet væk, indtil kunden selv siger, at han har en kode */
  const [visRabat, setVisRabat] = useState(false);
  const [coupon, setCoupon] = useState<{ code: string; pct: number } | null>(null);
  const [couponError, setCouponError] = useState(false);
  const [couponChecking, setCouponChecking] = useState(false);

  async function applyCoupon() {
    const code = couponInput.trim();
    if (!code) return;
    setCouponChecking(true);
    setCouponError(false);
    // Ordren sendes med: weekendudsalgets kode gælder kun bestemte datoer og
    // kun det udstyr, der stadig står tilbage. Almindelige koder ignorerer det.
    const productIds = [
      ...(speaker && speaker !== "effects-only" ? [speaker] : []),
      ...selectedAddons,
      ...cartItems.filter(c => c.productId !== DJ_ID).map((c) => c.productId),
    ].filter(Boolean);
    const params = new URLSearchParams({ code });
    // dateKey, ikke toISOString: en dato valgt i kalenderen er lokal midnat, og
    // .toISOString().slice(0,10) ville sende dagen FØR i dansk sommertid
    if (pickupDate) params.set("pickup", dateKey(pickupDate));
    if (returnDate) params.set("returnDate", dateKey(returnDate));
    if (productIds.length) params.set("products", productIds.join(","));

    try {
      const res = await fetch(`/api/discount?${params.toString()}`);
      const json: { valid: boolean; code?: string; pct?: number } = await res.json();
      if (json.valid && json.code && json.pct) {
        setCoupon({ code: json.code, pct: json.pct });
      } else {
        setCoupon(null);
        setCouponError(true);
      }
    } catch {
      setCoupon(null);
      setCouponError(true);
    } finally {
      setCouponChecking(false);
    }
  }
  const [checkoutSecret, setCheckoutSecret] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  /** Ordrenummeret fra serveren, vises på kvitteringen, så kunden har noget at henvise til */
  const [ordreNr, setOrdreNr] = useState<string>("");
  /**
   * Kvitteringen som data. Gemmes i kundens egen browser og lægges i URL'en,
   * så han kan opdatere siden, gemme et bogmærke og printe den, i stedet for
   * at stå på /?product=thumpgo, hvor et enkelt tryk på Opdater sender
   * ham tilbage i bookingflowet.
   */
  const [kvittering, setKvittering] = useState<KvitteringData | null>(null);
  const [error, setError] = useState("");
  /** Tom /book skal ikke vise højtalervælgeren før vi ved om URL'en har et produkt. */
  const [urlTjekket, setUrlTjekket] = useState(false);
  const [urlProdukt, setUrlProdukt] = useState<string | null>(null);

  // Availability state, only checked for the selected dates (step 2).
  // No overview check in step 1: a single booking somewhere in the coming
  // weeks must not mark a product as sold out before dates are chosen.
  const [availSelected, setAvailSelected] = useState<AvailabilityData | null>(null);
  const [soldOutMsg, setSoldOutMsg] = useState("");
  const preselected = useRef(false);
  /** Først når den gemte kurv er læst, må ?product= lægge noget oveni */
  const [kurvHentet, setKurvHentet] = useState(false);

  /*
   * Hent den gemte kurv én gang ved opstart. Det sker FØR ?product= læses,
   * så et produkt der allerede var i gang lægges i kurven i stedet for at
   * blive overskrevet af det nye. Ukendte produkter og datoer i fortiden
   * tages ikke med, kalenderen og kataloget ville alligevel afvise dem.
   */
  useEffect(() => {
    try {
      const rå = window.localStorage.getItem(KURV_NØGLE);
      if (!rå) return;
      const gemt = JSON.parse(rå) as Partial<GemtKurv>;
      if (gemt.v !== 1 || typeof gemt.gemt !== "number" || Date.now() - gemt.gemt > KURV_LEVETID_MS) {
        window.localStorage.removeItem(KURV_NØGLE);
        return;
      }
      const kendt = (id: string) =>
        speakers.some((x) => x.id === id) || rentalProducts.some((x) => x.id === id) || catalog.addons.some((x) => x.id === id);
      const linjer = (Array.isArray(gemt.cartItems) ? gemt.cartItems : []).filter(
        (c) => c && typeof c.productId === "string" && typeof c.name === "string" && typeof c.price === "number" && kendt(c.productId),
      );
      const valgt =
        typeof gemt.speaker === "string" && (gemt.speaker === "effects-only" || kendt(gemt.speaker)) ? gemt.speaker : null;
      const tilvalg = (Array.isArray(gemt.selectedAddons) ? gemt.selectedAddons : []).filter(
        (id): id is string => typeof id === "string" && addons.some((a) => a.id === id),
      );
      if (!linjer.length && !valgt && !tilvalg.some((id) => !DELIVERY_IDS.includes(id))) return;
      setCartItems(linjer);
      setSpeaker(valgt);
      setSelectedAddons(tilvalg);
      if (gemt.djHours && typeof gemt.djHours.before23 === "number" && typeof gemt.djHours.after23 === "number") {
        try {
          const v = priceDj(gemt.djHours);
          setDjHours({ before23: v.before23, after23: v.after23 });
        } catch {
          /* ugyldige timer: standardvalget beholdes */
        }
      }
      if (typeof gemt.lydmandTimer === "number" && gemt.lydmandTimer > 0) setLydmandTimer(gemt.lydmandTimer);
      if (typeof gemt.lydmandFra === "string") setLydmandFra(gemt.lydmandFra);
      if (typeof gemt.lydmandTil === "string") setLydmandTil(gemt.lydmandTil);
      const idag = new Date();
      idag.setHours(0, 0, 0, 0);
      const p = gemt.pickupDate ? new Date(gemt.pickupDate) : null;
      const r = gemt.returnDate ? new Date(gemt.returnDate) : null;
      if (p && r && !isNaN(p.getTime()) && !isNaN(r.getTime()) && p >= idag && r >= p) {
        setPickupDate(p);
        setReturnDate(r);
        if (gemt.pickupSlot === "early" || gemt.pickupSlot === "late") setPickupSlot(gemt.pickupSlot);
        if (gemt.returnSlot === "early" || gemt.returnSlot === "late") setReturnSlot(gemt.returnSlot);
      }
      if (typeof gemt.deliveryAddress === "string") setDeliveryAddress(gemt.deliveryAddress);
      if (valgt && typeof gemt.step === "number" && gemt.step >= 1 && gemt.step <= 4) setStep(Math.floor(gemt.step));
    } catch {
      /* ugyldigt indhold eller privat tilstand: så starter kurven tom */
    } finally {
      setKurvHentet(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Drawer: scroll altid til toppen når man skifter step
  useEffect(() => {
    if (inDrawer && variant !== "page") {
      document.getElementById("booking-drawer-scroll")?.scrollTo({ top: 0 });
    } else if (variant === "page") {
      window.scrollTo({ top: 0 });
    }
  }, [step, inDrawer]);

  // Soft-nav til nyt ?product= → tillad preselect igen
  useEffect(() => {
    preselected.current = false;
  }, [urlTick]);

  useEffect(() => {
    if (variant !== "page") return;
    if (typeof window === "undefined") return;
    const q = new URLSearchParams(window.location.search);
    // Et tilbud i URL'en er også en kurv på vej — ikke en tom /book
    setUrlProdukt(q.get("product") ?? q.get("tilbud"));
    setUrlTjekket(true);
  }, [urlTick, variant]);

  /**
   * Læg det aktuelle valg (produkt + tilvalg) i kurven i stedet for at smide
   * det væk, bruges når kunden vælger endnu et produkt. Levering beholdes
   * som valgt tilvalg (gælder hele ordren).
   */
  const stashSelectionToCart = useCallback(() => {
    setCartItems((prev) => {
      const items = [...prev];
      const priceOf = (base: number) => (isSummerSale() ? applyDiscount(base) : base);

      if (speaker && speaker !== "effects-only") {
        const sp = speakers.find((x) => x.id === speaker);
        const rp = rentalProducts.find((x) => x.id === speaker);
        const name = sp?.name ?? (rp ? (locale === "en" ? rp.name_en : rp.name_da) : speaker);
        items.push({ productId: speaker, name, price: priceOf(sp?.price ?? rp?.price ?? 0) });
      }
      // Valgte tilvalg følger med i kurven (undtagen levering, den gælder ordren)
      for (const a of addons) {
        if (selectedAddons.includes(a.id) && !DELIVERY_IDS.includes(a.id)) {
          items.push({ productId: a.id, name: addonLabel(a), price: a.id === DJ_ID ? djPris : priceOf(addonPris(a)), ...(a.id === DJ_ID ? {dj: djHours} : {}) });
        }
      }
      return items;
    });
    setSpeaker(null);
    setSelectedAddons((prev) => prev.filter((id) => DELIVERY_IDS.includes(id)));
    setDjHours(DJ_DEFAULT);
    setLydmandTimer(LYDMAND_STANDARD_TIMER);
    setLydmandFra("");
    setLydmandTil("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speaker, selectedAddons, addons, speakers, rentalProducts, locale, lydmandLabel, lydmandPris, djHours, djNavn, djPris]);

  /** Flere produkter fra ?extras=id,id, fx AI-lyssetup. */
  const lægExtrasIKurv = (primær: string) => {
    const extras = new URLSearchParams(window.location.search).get("extras");
    if (!extras) return;
    const ids = extras.split(",").map((s) => s.trim()).filter(Boolean);
    if (!ids.length) return;
    const priceOf = (base: number) => (isSummerSale() ? applyDiscount(base) : base);
    setCartItems((prev) => {
      const items = [...prev];
      const already = new Set(items.map((i) => i.productId));
      for (const id of ids) {
        if (already.has(id) || id === primær) continue;
        const rp = rentalProducts.find((p) => p.id === id);
        if (rp) {
          items.push({ productId: id, name: locale === "en" ? rp.name_en : rp.name_da, price: priceOf(rp.price) });
          already.add(id);
          continue;
        }
        const a = addons.find((p) => p.id === id);
        if (a) {
          items.push({ productId: id, name: a.label, price: priceOf(a.price) });
          already.add(id);
        }
      }
      console.log("[booking] extras i kurven", ids);
      return items;
    });
  };

  // Preselect product from ?product=ID, re-runs on soft-nav (urlTick).
  // Er der allerede et produkt i gang, lægges det i kurven først, så
  // "book endnu en ting" aldrig smider det første valg væk.
  useEffect(() => {
    if (!kurvHentet || preselected.current || typeof window === "undefined") return;
    const product = new URLSearchParams(window.location.search).get("product");
    if (!product) return;

    const hasCurrent = !!speaker;

    // Tilvalg bookes uden højtaler (lys, røg, subwoofer, stativer …)
    const addonMatch = addons.find((a) => a.id === product && !DELIVERY_IDS.includes(a.id));
    if (addonMatch) {
      console.log("[booking] Preselect addon:", product);
      preselected.current = true;
      if (speaker === "effects-only" && selectedAddons.includes(product)) {
        if(product===DJ_ID){const gear=new URLSearchParams(window.location.search).get("djGear");if(isDjGear(gear))chooseDjGear(gear!);else ensureDjGear();}
        setStep(2);
        return;
      }
      if (hasCurrent) stashSelectionToCart();
      if(product === DJ_ID) {
        const q=new URLSearchParams(window.location.search);
        const requestedGear=q.get("djGear");
        if(isDjGear(requestedGear)){const gear=rentalProducts.find(p=>p.id===requestedGear);if(gear)setCartItems(prev=>[...prev.filter(c=>!isDjGear(c.productId)),{productId:gear.id,name:locale==="en"?gear.name_en:gear.name_da,price:isSummerSale()?applyDiscount(gear.price):gear.price}]);}
        else ensureDjGear();
        try {
          const from = q.get("djFrom");
          const to = q.get("djTo");
          const ranged = from && to ? djHoursFromRange(from, to) : null;
          if (ranged) setDjHours(ranged);
          else {
            const v = priceDj({ before23: Number(q.get("djBefore") ?? 3), after23: Number(q.get("djAfter") ?? 0) });
            setDjHours(rangeFromHours({ before23: v.before23, after23: v.after23 }));
          }
        } catch { setDjHours(DJ_DEFAULT); }
      }
      setSpeaker("effects-only");
      setSelectedAddons((prev) => {
        const next = [...prev.filter((id) => DELIVERY_IDS.includes(id)), product];
        if (product !== DJ_ID) return next;
        const q = new URLSearchParams(window.location.search);
        const light = q.get("djLight");
        if (isDjLight(light) && q.get("djGear") !== "dj_pakke_stor" && !next.includes(light)) next.push(light);
        return next;
      });
      lægExtrasIKurv(product);
      setStep(2);
      return;
    }

    // Speakers + standalone rental products (lyskæder, discokugle, AV, festpakker, …)
    if (speakers.some((sp) => sp.id === product) || rentalProducts.some((p) => p.id === product)) {
      console.log("[booking] Preselect product:", product);
      preselected.current = true;
      if (speaker === product) {
        setStep(2);
        return;
      }
      if (hasCurrent) stashSelectionToCart();
      setSpeaker(product);
      lægExtrasIKurv(product);
      setStep(2);
      return;
    }

    console.log("[booking] Product not found yet, waiting:", product);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kurvHentet, speakers, rentalProducts, addons, urlTick, speaker, selectedAddons, stashSelectionToCart]);

  /**
   * Kommer man tilbage til /?kvittering=NR, opdatering, bogmærke, en mail til
   * sig selv, så skal kvitteringen stå der igen, ikke et tomt bookingflow.
   */
  useEffect(() => {
    if (typeof window === "undefined") return;
    const nr = new URLSearchParams(window.location.search).get("kvittering");
    if (!nr) return;
    try {
      const gemt = localStorage.getItem(KVITTERING_NØGLE + nr);
      if (!gemt) return;
      setKvittering(JSON.parse(gemt) as KvitteringData);
      setOrdreNr(nr);
      setDone(true);
    } catch {
      /* ugyldigt indhold: så viser vi bare bookingflowet */
    }
  }, []);

  // Fetch availability for selected date range (step 2 validation)
  const checkDateAvailability = useCallback(async (pickup: Date, ret: Date) => {
    setSoldOutMsg("");
    try {
      const from = dateKey(pickup);
      const to = dateKey(ret);
      const r = await fetch(`/api/availability?from=${from}&to=${to}`);
      const rå = (await r.json()) as Partial<AvailabilityData> | null;
      // Serveren kan svare uden tallene, fx når den kører på nødsvar. Så skal
      // kalenderen vise ukendt belægning, ikke kaste midt i kundens datovalg.
      const data: AvailabilityData = {
        inventory: rå?.inventory ?? {},
        booked: rå?.booked ?? {},
        blocked_dates: rå?.blocked_dates ?? [],
      };
      setAvailSelected(data);

      // Check if the selected product is available
      if (speaker === "effects-only") {
        // Check each selected effect addon
        if (selectedAddons.includes("lys")) {
          const lysRemaining = getRemaining(data, "lys");
          if (lysRemaining <= 0) {
            setSoldOutMsg(s.lightsSoldOutPeriod);
          }
        }
      } else if (speaker) {
        const remaining = getRemaining(data, speaker);
        const blocked = isBlockedForProduct(data, speaker);
        // Rental products may have no inventory entry yet, don't block
        const isKnownInventory = data.inventory[speaker] !== undefined;
        if (isKnownInventory && (remaining <= 0 || blocked)) {
          setSoldOutMsg(s.soldOutPeriod);
          // Ikke en fejl, men en mistet booking. Tælles, så vi kan se om vi
          // afviser kunder på datoer, hvor vi burde have haft mere udstyr.
          rapporterFejl("udsolgt", `${speaker} er optaget i den valgte periode`, {
            trin: 1,
            produkt: speaker,
            fra: dateKey(pickup),
            til: dateKey(ret),
          });
        }
        // Also check lys if it's an addon
        if (selectedAddons.includes("lys")) {
          const lysRemaining = getRemaining(data, "lys");
          if (lysRemaining <= 0) {
            setSoldOutMsg(s.lightsSoldOutPeriod);
          }
        }
      }
    } catch (e) {
      // Bookingen blokeres ikke af et fejlet opslag, men vi skal vide det:
      // kunden vælger så datoer uden at vide, om udstyret er ledigt
      rapporterFejl("ledighed_fejlede", e instanceof Error ? e.message : "ukendt", {
        trin: 1,
        produkt: speaker ?? undefined,
        fra: dateKey(pickup),
        til: dateKey(ret),
      });
    }
  }, [speaker, selectedAddons, s]);

  /*
   * /book?tilbud=X — et tilbud fra /admin/tilbud lægges i kurven som det, det
   * er: hver enhed som kurvlinje, teknikeren som lydmandstimer, kørslen som
   * kørselsvalg, datoerne og kundens oplysninger udfyldt. Kunden lander på
   * tilvalgstrinnet og kan rette det hele, før han betaler. Prisen slås op i
   * kataloget igen her, så det er kassens beløb, ikke tilbuddets.
   */
  const tilbudAnvendt = useRef<string | null>(null);
  const [tilbudId, setTilbudId] = useState<string | null>(null);
  const [tilbudNr, setTilbudNr] = useState<number | null>(null);
  const [tilbudFejl, setTilbudFejl] = useState(false);
  useEffect(() => {
    if (variant !== "page" || typeof window === "undefined" || !catalog.indlaest) return;
    const id = new URLSearchParams(window.location.search).get("tilbud");
    if (!id || tilbudAnvendt.current === id) return;
    tilbudAnvendt.current = id;
    (async () => {
      try {
        const r = await fetch(`/api/tilbud?id=${encodeURIComponent(id)}`);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const t = ((await r.json()) as { tilbud?: Tilbud }).tilbud;
        if (!t) throw new Error("tomt svar");
        const kurv = kurvFraTilbud(t, catalog);
        preselected.current = true;
        setSpeaker(null);
        setCartItems(kurv.enheder);
        setSelectedAddons([...(kurv.teknikerTimer ? [LYDMAND_ID] : []), ...(kurv.levering ? [kurv.levering] : [])]);
        if (kurv.teknikerTimer) setLydmandTimer(kurv.teknikerTimer);
        if (t.leveringsadresse) setDeliveryAddress(t.leveringsadresse);
        setForm((f) => ({
          ...f,
          name: t.kunde.navn || f.name,
          email: t.kunde.email || f.email,
          phone: t.kunde.telefon || f.phone,
          company: t.kunde.firma || f.company,
        }));
        setTilbudId(t.id);
        setTilbudNr(t.nr);

        // Datoerne fra tilbuddet, hvis de stadig kan vælges i kalenderen
        let harDatoer = false;
        if (t.fra && t.fra >= dateKey(new Date()) && !isBeforeEarliestPickup(hours, t.fra)) {
          const [y, m, d] = t.fra.split("-").map(Number);
          const fra = new Date(y, m - 1, d);
          let til = fra;
          if (t.til) {
            const [y2, m2, d2] = t.til.split("-").map(Number);
            til = new Date(y2, m2 - 1, d2);
          }
          if (diffDays(fra, til) < 1) til = new Date(fra.getFullYear(), fra.getMonth(), fra.getDate() + 1);
          if (diffDays(fra, til) <= 5) {
            setPickupDate(fra);
            setReturnDate(til);
            checkDateAvailability(fra, til);
            harDatoer = true;
          }
        }

        // Rabatkoden valideres som hvis kunden selv havde tastet den
        if (t.rabat?.code) {
          setCouponInput(t.rabat.code);
          setVisRabat(true);
          try {
            const q = new URLSearchParams({ code: t.rabat.code });
            if (harDatoer && t.fra) q.set("pickup", t.fra);
            const res = await fetch(`/api/discount?${q.toString()}`);
            const json: { valid: boolean; code?: string; pct?: number } = await res.json();
            if (json.valid && json.code && json.pct) setCoupon({ code: json.code, pct: json.pct });
          } catch {
            /* så kan kunden selv trykke "Anvend" */
          }
        }
        setStep(harDatoer ? 3 : 2);
        console.log("[booking] tilbud i kurven", t.nr, kurv.enheder.length, "enheder");
      } catch (e) {
        setTilbudFejl(true);
        setUrlProdukt(null);
        console.error("[booking] tilbuddet kunne ikke hentes:", e);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlTick, variant, catalog]);

  const isEffectsOnly = speaker === "effects-only";
  const selectedSpeaker = speakers.find((sp) => sp.id === speaker);
  const selectedRental = rentalProducts.find((p) => p.id === speaker);
  const isRentalOnly = !!selectedRental;

  // Filter addons by the product's allowedAddons list (undefined = show all)
  const allowedAddonIds = selectedSpeaker?.allowedAddons ?? selectedRental?.allowedAddons;
  // Ydelser (lydmand) kan tilvælges på alt, en whitelist handler om grej, der passer sammen
  const visibleAddons = allowedAddonIds
    ? addons.filter((a) => allowedAddonIds.includes(a.id) || isServiceAddon(a))
    : addons;
  const rentalPeriode = selectedRental ? periodePrisFor(selectedRental.id)?.periode : undefined;
  const rentalName = selectedRental
    ? (rentalPeriode
        ? periodeNavn(locale === "en" ? selectedRental.name_en : selectedRental.name_da, rentalPeriode, locale)
        : locale === "en"
          ? selectedRental.name_en
          : selectedRental.name_da)
    : null;
  const hasLights = selectedAddons.includes("lys");
  const DELIVERY_IDS: readonly string[] = DELIVERY_ADDON_IDS;
  // Pakker med lydmand har kørslen med i prisen: den står ikke som tilvalg
  // (så den ikke betales to gange), men ordren får stadig deliveryOptionId
  const includedDelivery = bundleIncludesDelivery(selectedRental) ?? cartItems.map(c => bundleIncludesDelivery(rentalProducts.find(p => p.id === c.productId))).find(Boolean) ?? (orderHasDj ? "levering_begge" : null);
  const hasDelivery = !!includedDelivery || selectedAddons.some((id) => DELIVERY_IDS.includes(id));
  const deliveryChoice = includedDelivery ?? selectedAddons.find((id) => DELIVERY_IDS.includes(id)) ?? null;
  // Kørsel uden adresse er ubrugelig, så ved vi ikke hvor vi skal hen
  const deliveryAddressMissing = hasDelivery && deliveryAddress.trim().length < 5;

  // Bookes ét enkelt tilvalg uden højtaler (fx subwoofer eller røgmaskine),
  // vis produktets eget navn/billede i stedet for den generiske "Kun effekter"
  const soloAddons = addons.filter((a) => selectedAddons.includes(a.id) && !DELIVERY_IDS.includes(a.id));
  // Én vare som hovedlinje bærer sit periodemærke: "Røgmaskine (Halloween-pris)"
  const effectsLabel = soloAddons.length === 1 ? addonLabel(soloAddons[0]) : s.effectsOnlyLabel;
  const effectsImage =
    soloAddons.length === 1 && soloAddons[0].image
      ? soloAddons[0].image
      : hasLights
        ? "/images/product-lys-v4-white.webp"
        : "/images/product-rog-v2-white.webp";

  /*
   * Skifter datoen, skal tidsrummet passe til den nye dag, en fredag har
   * åbningstid, en lørdag har ikke. Findes det valgte tidsrum ikke på den nye
   * dato, falder vi tilbage på det gratis valg.
   */
  useEffect(() => {
    if (!pickupDate) return;
    const iso = dateKey(pickupDate);
    const slots = timeSlots(hours, iso);
    if (slots.length === 0) return;
    setPickupSlot((prev) => (prev === "outside" || slots.some((sl) => sl.id === prev) ? prev : defaultTimeSlot()));
  }, [pickupDate, hours]);

  useEffect(() => {
    if (!returnDate) return;
    const iso = dateKey(returnDate);
    const slots = timeSlots(hours, iso);
    if (slots.length === 0) return;
    setReturnSlot((prev) => (prev === "outside" || slots.some((sl) => sl.id === prev) ? prev : defaultTimeSlot()));
  }, [returnDate, hours]);

  // Kører vi selv ud med anlægget, er der ikke noget møde at lægge tid på
  // så aftaler vi tidspunktet i telefonen i stedet
  const kørselsveje = deliveryDirections(deliveryChoice ?? "");

  const summer = isSummerSale();
  const summerLabel = t[locale].summer;
  const rentalDays = pickupDate && returnDate ? diffDays(pickupDate, returnDate) : 3;
  const multiplier = dayMultiplier[rentalDays] ?? 1;
  // Hovedproduktet kan også have periodepris (low fog til Halloween)
  const speakerBasePrice = selectedSpeaker
    ? Math.round((periodePrisFor(selectedSpeaker.id)?.pris ?? selectedSpeaker.price) * multiplier)
    : selectedRental
      ? Math.round((periodePrisFor(selectedRental.id)?.pris ?? selectedRental.price) * multiplier)
      : 0;
  const speakerPrice = summer ? applyDiscount(speakerBasePrice) : speakerBasePrice;
  const addonsBasePrice = addons
    .filter((a) => selectedAddons.includes(a.id))
    .reduce((sum, a) => sum + addonPris(a), 0);
  const addonsPrice = summer ? applyDiscount(addonsBasePrice - (harDj ? djPris : 0)) + (harDj ? djPris : 0) : addonsBasePrice;
  // Bookes der kun tilvalg (fx en røgmaskine), står de som hovedlinjen i kurven,
  // og speakerPrice er 0 — linjen skal vise tilvalgenes pris, ikke "0 kr"
  const soloBase = soloAddons.reduce((sum, a) => sum + addonPris(a), 0);
  const soloPris = summer ? applyDiscount(soloBase - (harDj ? djPris : 0)) + (harDj ? djPris : 0) : soloBase;
  const cartTotal = cartItems.reduce((sum, item) => sum + item.price, 0);
  const subtotal = speakerPrice + addonsPrice + cartTotal;
  // Rabatkode: procenten kommer fra /api/discount og er kun til visning
  // ved onlinebetaling genberegner serveren alt og lægger Stripe-kuponen på.
  const discountedSubtotal = coupon ? subtotal - Math.round(subtotal * coupon.pct) / 100 : subtotal;
  const policyIds = [...(speaker && !isEffectsOnly ? [speaker] : []), ...selectedAddons, ...cartItems.map(c => c.productId)];
  const directions = orderDelivery(policyIds);
  const outsideFee = handoverFee(hours, pickupDate ? dateKey(pickupDate) : "", returnDate ? dateKey(returnDate) : "", policyIds, pickupSlot, returnSlot);
  const minimumError = minimumOrderError(discountedSubtotal, directions.any, locale);
  const total = discountedSubtotal + outsideFee;
  const totalBeforeDiscount = (summer ? speakerBasePrice + addonsBasePrice + cartTotal : subtotal) + outsideFee;

  /*
   * Flere enheder af samme produkt: hver enhed er sin egen kurvlinje, payload,
   * serverens lagertælling og Stripe regner pr. linje, men kurven VISES som én
   * linje pr. produkt med − antal +. Hovedproduktets ekstra enheder ligger også
   * som kurvlinjer.
   */
  const antalAf = (id: string) =>
    (speaker === id ? 1 : 0) +
    (selectedAddons.includes(id) && !DELIVERY_IDS.includes(id) ? 1 : 0) +
    cartItems.filter((c) => c.productId === id).length;

  /** Ledige enheder i den valgte periode, uden lagertal er der intet loft */
  const ledigeAf = (id: string) =>
    availSelected && availSelected.inventory[id] !== undefined
      ? getRemaining(availSelected, id)
      : Infinity;

  /** Kan der lægges én enhed mere i kurven uden at booke forbi det ledige? */
  const kanLæggeTil = (id: string) => id !== DJ_ID && antalAf(id) < ledigeAf(id);

  /** Første produkt hvor ordren kræver flere enheder end der er ledige i perioden */
  const qtyShortage = (() => {
    if (!availSelected) return null;
    const behov = new Map<string, { navn: string; antal: number }>();
    const læg = (id: string, navn: string) => {
      const e = behov.get(id);
      if (e) e.antal += 1;
      else behov.set(id, { navn, antal: 1 });
    };
    if (speaker && speaker !== "effects-only") {
      læg(speaker, selectedSpeaker?.name ?? rentalName ?? speaker);
    }
    for (const a of addons) {
      if (selectedAddons.includes(a.id) && !DELIVERY_IDS.includes(a.id)) læg(a.id, a.label);
    }
    for (const c of cartItems) læg(c.productId, c.name);
    for (const [id, e] of behov) {
      if (availSelected.inventory[id] === undefined) continue;
      const rest = getRemaining(availSelected, id);
      if (rest < e.antal) return { navn: e.navn, rest };
    }
    return null;
  })();
  const qtyShortageMsg = qtyShortage
    ? locale === "en"
      ? qtyShortage.rest > 0
        ? `Only ${qtyShortage.rest} × ${qtyShortage.navn} available in the selected period, adjust the quantity`
        : `${qtyShortage.navn} is booked out in the selected period`
      : qtyShortage.rest > 0
        ? `Der er kun ${qtyShortage.rest} stk. ${qtyShortage.navn} ledig${qtyShortage.rest === 1 ? "" : "e"} i den valgte periode, sæt antallet ned`
        : `${qtyShortage.navn} er optaget i den valgte periode`
    : "";

  // Kurv-summary op til draweren (fane når draweren er pakket væk)
  const cartCount = cartItems.length + (speaker && !isEffectsOnly ? 1 : 0) + soloAddons.length;
  const tomKurv =
    variant === "page" &&
    urlTjekket &&
    !urlProdukt &&
    !speaker &&
    cartItems.length === 0 &&
    selectedAddons.filter((id) => !DELIVERY_IDS.includes(id)).length === 0;
  useEffect(() => {
    onSummaryChange?.({ count: cartCount, total });
  }, [cartCount, total, onSummaryChange]);

  // Gem kurven, så den står der igen efter et sideskift. Tømmes når ordren er
  // sendt, kunden skal ikke møde en fuld kurv efter at have betalt.
  useEffect(() => {
    if (!kurvHentet) return;
    try {
      const harIndhold = cartItems.length > 0 || !!speaker || selectedAddons.some((id) => !DELIVERY_IDS.includes(id));
      if (done || !harIndhold) {
        window.localStorage.removeItem(KURV_NØGLE);
        return;
      }
      const gemt: GemtKurv = {
        v: 1,
        gemt: Date.now(),
        cartItems,
        speaker,
        selectedAddons,
        djHours,
        lydmandTimer,
        lydmandFra,
        lydmandTil,
        pickupDate: pickupDate ? pickupDate.toISOString() : null,
        returnDate: returnDate ? returnDate.toISOString() : null,
        pickupSlot,
        returnSlot,
        deliveryAddress,
        step,
      };
      window.localStorage.setItem(KURV_NØGLE, JSON.stringify(gemt));
    } catch {
      /* privat tilstand eller fyldt lager: så huskes kurven ikke */
    }
  }, [kurvHentet, done, cartItems, speaker, selectedAddons, djHours, lydmandTimer, lydmandFra, lydmandTil, pickupDate, returnDate, pickupSlot, returnSlot, deliveryAddress, step]);

  // GA4 form_start, booking step 4 (kontaktoplysninger), ikke kontakt/nyhedsbrev
  useEffect(() => {
    if (step === 4 && !checkoutSecret && !done) {
      trackBookingFormStart({ value: total, itemCount: cartCount });
    }
  }, [step, checkoutSecret, done, total, cartCount]);

  function formatDate(d: Date) {
    return `${s.dayNames[d.getDay()]} ${d.getDate()}. ${s.monthNames[d.getMonth()].toLowerCase().slice(0, 3)}`;
  }

  const periodLabel = pickupDate && returnDate
    ? `${formatDate(pickupDate)} \u2192 ${formatDate(returnDate)} (${rentalDays} ${rentalDays === 1 ? s.day : s.days})`
    : s.notSelected;

  function handleDateSelect(d: Date) {
    setSoldOutMsg("");
    // Knappen er allerede spærret; det her holder også når datoen kommer et
    // andet sted fra (tastatur, en gammel fane med en anden indstilling)
    if (isBeforeEarliestPickup(hours, dateKey(d))) {
      setSoldOutMsg(s.earliestStart.replace("{date}", formatShortDate(aktivEarliestPickup(hours), locale)));
      return;
    }
    if (!pickupDate || (pickupDate && returnDate)) {
      setPickupDate(d);
      setReturnDate(null);
      setAvailSelected(null);
    } else {
      if (d <= pickupDate) {
        setPickupDate(d);
        setReturnDate(null);
        setAvailSelected(null);
      } else {
        const days = diffDays(pickupDate, d);
        if (days >= 1 && days <= 5) {
          setReturnDate(d);
          checkDateAvailability(pickupDate, d);
        }
      }
    }
  }

  // Er kørslen med i pakken, må et tidligere valgt kørsels-tilvalg ikke blive
  // hængende fra et andet produkt, det ville lægge 495-795 kr oveni.
  useEffect(() => {
    if (!includedDelivery) return;
    setSelectedAddons((prev) => (prev.some((id) => DELIVERY_IDS.includes(id)) ? prev.filter((id) => !DELIVERY_IDS.includes(id)) : prev));
  }, [includedDelivery, DELIVERY_IDS]);

  function toggleAddon(id: string) {
    if(id===DJ_ID && !selectedAddons.includes(id)) ensureDjGear();
    setSelectedAddons((prev) => {
      if (prev.includes(id)) return prev.filter((a) => a !== id);
      // De to leveringsvarianter udelukker hinanden
      if (DELIVERY_IDS.includes(id)) {
        return [...prev.filter((a) => !DELIVERY_IDS.includes(a)), id];
      }
      return [...prev, id];
    });
    if (DELIVERY_IDS.includes(id) && selectedAddons.includes(id)) {
      setDeliveryAddress("");
    }
  }

  function nextStep() {
    if(step===3 && ((orderHasDj && !selectedDjGear) || minimumError)) return;
    setStep((st) => Math.min(st + 1, 4));
  }

  function prevStep() {
    setStep((st) => Math.max(st - 1, 1));
  }

  /** Læg endnu en enhed af et produkt i kurven, "4 stk. af samme højtaler" */
  function lægEnhedTil(productId: string) {
    if (!kanLæggeTil(productId)) return;
    const priceOf = (base: number) => (isSummerSale() ? applyDiscount(base) : base);
    const sp = speakers.find((x) => x.id === productId);
    const rp = rentalProducts.find((x) => x.id === productId);
    const ad = addons.find((x) => x.id === productId);
    // Interne varer (forbrugsmaterialer) kan kun komme i kurven fra et tilbud,
    // men så skal + også virke på dem
    const intern = ad ? undefined : catalog.addons.find((x) => x.id === productId && isInternalAddon(x));
    const navn = sp?.name ?? (rp ? (locale === "en" ? rp.name_en : rp.name_da) : ad?.label ?? intern?.[locale]?.label);
    const pris = sp?.price ?? rp?.price ?? ad?.price ?? intern?.price;
    if (!navn || typeof pris !== "number") return;
    setCartItems((prev) => [...prev, { productId, name: navn, price: priceOf(pris) }]);
  }

  /** Fjern én enhed igen, den senest tilføjede kurvlinje med det id */
  function fjernEnhed(productId: string) {
    setCartItems((prev) => {
      const idx = prev.map((c) => c.productId).lastIndexOf(productId);
      return idx === -1 ? prev : prev.filter((_, i) => i !== idx);
    });
  }

  /**
   * Fjern det produkt, man er i gang med.
   *
   * Kurven viste kun de EKSTRA varer, så havde man ét produkt, var der intet
   * kryds, og ingen vej ud af et forkert valg uden at genindlæse siden.
   * Er kurven tom bagefter, ryger man tilbage til produktvalget; ellers
   * fortsætter man med resten af kurven.
   */
  function fjernHovedprodukt() {
    setSpeaker(null);
    // Tilvalg hører til produktet, kørsel gælder hele ordren og bliver
    setSelectedAddons((prev) => prev.filter((id) => (DELIVERY_ADDON_IDS as readonly string[]).includes(id)));
    if (cartItems.length === 0) setStep(1);
  }

  /**
   * Produktvalget på trin 1 skal LÆGGE TIL, ikke bytte ud. Chippen på
   * datotrinnet sender kunden tilbage hertil for at hente endnu et produkt,
   * og før røg det igangværende produkt med i byttet: fem varer i kurven
   * blev til én (Frederiks mail 9. dec 2026). Samme regel som ?product= fra
   * produktsiderne: det, der er i gang, lægges i kurven først. Vil man af
   * med det, står det med et kryds i kurven.
   */
  function vælgProdukt(id: string) {
    if (speaker === id) { nextStep(); return; }
    if (speaker) stashSelectionToCart();
    setSpeaker(id);
    nextStep();
  }

  /** "Kun lys"/"Kun røg" på trin 1: samme regel, kørslen følger ordren */
  function vælgKunEffekt(addonId: string) {
    if (isEffectsOnly && selectedAddons.includes(addonId)) { nextStep(); return; }
    if (speaker) stashSelectionToCart();
    setSpeaker("effects-only");
    setSelectedAddons((prev) => [...prev.filter((x) => DELIVERY_IDS.includes(x)), addonId]);
    nextStep();
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    try {requireDjGear([...(speaker?[speaker]:[]),...selectedAddons,...cartItems.map(c=>c.productId)]);} catch {setError(locale==="en"?"Choose DJ equipment before booking.":"Vælg gear til DJ’en før booking.");setStep(3);return;}
    // Har kunden valgt kørsel, skal vi vide hvorhen, ellers bliver leveringen
    // aldrig sat på ordren
    if (deliveryAddressMissing) {
      setShowDeliveryError(true);
      setStep(3);
      return;
    }
    // Kræver ordren flere enheder end der er ledige, skal antallet rettes i
    // kurven, ikke sendes som en ordre vi ikke kan levere
    if (qtyShortageMsg) {
      setStep(3);
      return;
    }
    if (minimumError) { setError(minimumError); setStep(3); return; }
    setSubmitting(true);
    setError("");

    try {
      const res = await fetch("/api/book", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          speaker: isEffectsOnly
            ? locale === "en"
              ? "Effects only"
              : "Kun effekter"
            : selectedSpeaker?.name ?? rentalName,
          speakerId: isEffectsOnly ? "effects-only" : speaker,
          speakerSize: isEffectsOnly || isRentalOnly ? "" : selectedSpeaker?.size,
          period: periodLabel,
          pickup: pickupDate?.toISOString(),
          returnDate: returnDate?.toISOString(),
          // Kalenderdagen som den ser ud for kunden. pickup er et tidspunkt, og
          // .slice(0,10) på det ville ramme dagen før i dansk sommertid
          pickupDay: pickupDate ? dateKey(pickupDate) : undefined,
          returnDay: returnDate ? dateKey(returnDate) : undefined,
          // Hvornår kunden vil mødes, serveren slår gebyret op selv
          pickupSlot,
          returnSlot,
          days: rentalDays,
          addons: addons
            .filter((a) => selectedAddons.includes(a.id) && a.id !== LYDMAND_ID && a.id !== DJ_ID)
            .map((a) => a.label),
          addonIds: addons
            .filter((a) => selectedAddons.includes(a.id) && a.id !== LYDMAND_ID && a.id !== DJ_ID)
            .map((a) => a.id),
          // Lydmanden er én linje med timerne i navnet og hele beløbet, så
          // står "Lydmand, 4 timer (kl. 18–22)" i mail, admin og på lejesedlen
          cartItems: [
            ...cartItems.map((item) => ({ name: item.name, price: item.price, productId: item.productId, ...(item.dj ? {dj:item.dj} : {}) })),
            ...(harDj ? [{ name: djNavn, price: djPris, productId: DJ_ID, dj: djHours }] : []),
            ...(harLydmand ? [{ name: lydmandLabel, price: lydmandPris, quantity: lydmandAntal, productId: LYDMAND_ID }] : []),
          ],
          deliveryAddress: hasDelivery ? deliveryAddress.trim() : undefined,
          deliveryOptionId: deliveryChoice ?? undefined,
          total,
          discountCode: coupon?.code,
          locale,
          newsletter,
          paymentChoice: payMethod,
          // Bookingen kommer fra et tilbud: så markerer serveren tilbuddet som booket
          ...(tilbudId ? { tilbudId } : {}),
          ...form,
        }),
      });

      if (!res.ok) {
        // Den vigtigste fejl i hele forløbet: kunden var klar til at købe.
        // Uden det her så vi kun de bookinger der lykkedes.
        const svar = await res.text().catch(() => "");
        rapporterFejl("booking_fejlede", `HTTP ${res.status} fra /api/book`, {
          trin: 3,
          produkt: speaker ?? undefined,
          fra: pickupDate ? dateKey(pickupDate) : undefined,
          til: returnDate ? dateKey(returnDate) : undefined,
          status: res.status,
          svar: svar.slice(0, 300),
        });
        // Afviser serveren datoen (fx fordi vi har lukket for nye lejeperioder
        // frem til en dato), skal kunden læse HVORFOR, ikke "booking fejlede"
        if (res.status === 400) {
          let besked = "";
          try {
            besked = String((JSON.parse(svar) as { error?: unknown })?.error ?? "").trim();
          } catch {
            // ikke JSON, så falder vi tilbage på den generelle besked
          }
          if (besked) throw new Error(besked);
        }
        throw new Error(s.bookingFailed);
      }
      const bookResult = await res.json().catch(() => ({}));
      if (bookResult?.bookingId) {
        const nr = String(bookResult.bookingId).replace("booking_", "");
        setOrdreNr(nr);

        const data: KvitteringData = {
          nr,
          oprettet: new Date().toISOString(),
          navn: form.name,
          email: form.email,
          telefon: form.phone,
          periode: periodLabel,
          sted: hasDelivery && deliveryAddress ? `${s.successDelivery} ${deliveryAddress}` : `${s.successPickup} ${pickupAddress}`,
          linjer: [
            ...(outsideFee ? [{ label: outsideFeeLabel(locale), value: `${outsideFee} kr` }] : []),
            ...kvitteringsLinjer(),
          ],
          total,
          betaling: payMethod,
        };
        setKvittering(data);
        try {
          localStorage.setItem(KVITTERING_NØGLE + nr, JSON.stringify(data));
        } catch {
          /* privat tilstand: så kan kvitteringen ikke hentes frem igen */
        }
        // URL'en skal pege på kvitteringen, ikke på produktet man kom fra
        try {
          window.history.replaceState(null, "", `${locale === "en" ? "/en/book" : "/book"}?kvittering=${nr}`);
        } catch {
          /* ikke kritisk */
        }
      }
      try {
        // Først når bookingen er gået igennem, en halv udfyldt formular skal
        // ikke kunne lægge sig til rette i browseren
        localStorage.setItem(
          "booking_kontakt",
          JSON.stringify({ name: form.name, email: form.email, phone: form.phone, company: form.company }),
        );
      } catch {
        /* privat tilstand: så husker vi ikke noget */
      }
      // Subscribe to newsletter if checked
      if (newsletter && form.email) {
        fetch("/api/newsletter", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: form.email }),
        }).catch(() => {});
      }
      // Konvertering: ved afhentningsbetaling er bookingen gennemført her.
      // Ved online betaling sporer vi først på kvitteringssiden, når Stripe
      // har bekræftet betalingen, ellers tælles afbrudte betalinger med.
      const purchaseItems = [
        ...(selectedSpeaker ? [{ id: selectedSpeaker.id, name: selectedSpeaker.name, price: speakerPrice }] : []),
        ...(selectedRental ? [{ id: selectedRental.id, name: rentalName ?? selectedRental.id, price: speakerPrice }] : []),
        ...addons.filter((a) => selectedAddons.includes(a.id)).map((a) => ({ id: a.id, name: addonLabel(a), price: addonPris(a) })),
        ...cartItems.map((ci) => ({ id: ci.productId, name: ci.name, price: ci.price })),
      ];
      if (payMethod !== "online") {
        trackPurchase({
          transactionId: bookResult.bookingId ?? `booking_${Date.now()}`,
          value: total,
          items: purchaseItems,
          paymentMethod: "pickup",
        });
      }
      if (payMethod === "online") {
        // Online-betaling: opret Checkout Session (beløb beregnes server-side)
        // Stripe regner pr. id, lydmanden sendes én gang pr. time
        const itemIds: string[] = [
          ...(!isEffectsOnly && speaker ? [speaker] : []),
          ...selectedAddons.filter((id) => id !== LYDMAND_ID && id !== DJ_ID && !(orderHasDj && DELIVERY_IDS.includes(id))),
          ...(harLydmand ? Array.from({ length: lydmandAntal }, () => LYDMAND_ID) : []),
          ...cartItems.filter(c => c.productId !== DJ_ID).map((c) => c.productId),
        ];
        const payRes = await fetch("/api/stripe/create-checkout-session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: [...itemIds.map((id) => ({ id })), ...(harDj ? [{id:DJ_ID,dj:djHours}] : []), ...cartItems.filter(c=>c.productId===DJ_ID).map(c=>({id:DJ_ID,dj:c.dj}))],
            bookingId: bookResult.bookingId,
            locale,
            discountCode: coupon?.code,
            // Weekendudsalgets kode gælder kun bestemte datoer og produkter
            pickup: pickupDate?.toISOString(),
            returnDate: returnDate?.toISOString(),
            pickupDay: pickupDate ? dateKey(pickupDate) : undefined,
            returnDay: returnDate ? dateKey(returnDate) : undefined,
            // Gebyret for at mødes uden for åbningstid lægges på server-side
            pickupSlot,
            returnSlot,
          }),
        });
        if (!payRes.ok) {
          const svar = await payRes.text().catch(() => "");
          rapporterFejl("betaling_fejlede", `HTTP ${payRes.status} fra Stripe-kaldet`, {
            trin: 4,
            produkt: speaker ?? undefined,
            status: payRes.status,
            svar: svar.slice(0, 300),
          });
          throw new Error("payment");
        }
        const { clientSecret } = await payRes.json();
        setCheckoutSecret(clientSecret);
        return;
      }
      setDone(true);
    } catch {
      setError(s.errorRetry);
    } finally {
      setSubmitting(false);
    }
  }

  // Mount Stripe Embedded Checkout når client secret er klar
  useEffect(() => {
    if (!checkoutSecret) return;
    let checkout: { destroy: () => void } | null = null;
    let cancelled = false;
    (async () => {
      try {
        const cfg = await fetch("/api/stripe/config").then((r) => r.json());
        const stripe = await loadStripe(cfg.publishableKey);
        if (!stripe || cancelled) return;
        checkout = await (stripe as any).createEmbeddedCheckoutPage({ clientSecret: checkoutSecret });
        if (cancelled) { checkout.destroy(); return; }
        checkout.mount("#stripe-checkout");
        document.getElementById("booking-drawer-scroll")?.scrollTo({ top: 0 });
      } catch (err) {
        console.error("[stripe] embedded checkout mount failed:", err);
        setError(s.errorRetry);
        setCheckoutSecret(null);
      }
    })();
    return () => {
      cancelled = true;
      checkout?.destroy();
    };
  }, [checkoutSecret, s.errorRetry]);

  // Samme antal og linjetotal på alle trin og på kvitteringen.
  const ordreLinjer = (() => {
    const grupper = new Map<string, { id: string; navn: string; antal: number; pris: number }>();
    const læg = (id: string, navn: string, pris: number) => {
      const g = grupper.get(id);
      if (g) { g.antal++; g.pris += pris; }
      else grupper.set(id, { id, navn, antal: 1, pris });
    };
    if (speaker && !isEffectsOnly) læg(speaker, selectedSpeaker?.name ?? rentalName ?? speaker, speakerPrice);
    for (const a of addons.filter(a => selectedAddons.includes(a.id))) {
      læg(a.id, addonLabel(a), summer && a.id !== DJ_ID ? applyDiscount(addonPris(a)) : addonPris(a));
    }
    for (const c of cartItems) læg(c.productId, c.name, c.price);
    return [...grupper.values()];
  })();
  const kvitteringsLinjer = () => ordreLinjer.map(g => ({
    label: g.antal > 1 ? `${g.antal} × ${g.navn}` : g.navn, value: `${g.pris} kr`,
  }));

  function fjernVare(id: string, alle = false) {
    if (!alle && cartItems.some(c => c.productId === id)) { fjernEnhed(id); return; }
    setCartItems(prev => prev.filter(c => c.productId !== id));
    const restTilvalg = selectedAddons.filter(a => a !== id);
    setSelectedAddons(restTilvalg);
    const restVarer = restTilvalg.filter(a => !DELIVERY_IDS.includes(a));
    const fjernerHoved = speaker === id || (isEffectsOnly && restVarer.length === 0);
    if (fjernerHoved) setSpeaker(null);
    if ((fjernerHoved || !speaker) && !cartItems.some(c => c.productId !== id) && !restVarer.length) setStep(1);
  }

  function KurvListe() {
    const varer = ordreLinjer.filter(g => !DELIVERY_IDS.includes(g.id));
    if (!varer.length) return null;
    return (
      <div className="glass rounded-xl p-4" role="group" aria-label={locale === "en" ? "Your cart" : "Din kurv"}>
        <p className="text-sm font-semibold mb-2">{locale === "en" ? "In your cart:" : "I din kurv:"}</p>
        {varer.map(g => (
          <div key={g.id} role="group" aria-label={g.navn} className="flex flex-wrap items-center justify-between gap-2 text-sm py-2">
            <span className="min-w-0 basis-full sm:basis-auto sm:flex-1 text-white/70">{g.navn}</span>
            {g.id !== DJ_ID && g.id !== LYDMAND_ID && (
              <AntalVælger antal={g.antal} onMinus={() => fjernVare(g.id)}
                onPlus={kanLæggeTil(g.id) ? () => lægEnhedTil(g.id) : undefined} locale={locale} />
            )}
            <span className="flex shrink-0 items-center gap-3">
              <span className="text-brand-400">{g.pris} kr</span>
              <button type="button" onClick={() => fjernVare(g.id, true)}
                aria-label={locale === "en" ? "Remove" : "Fjern"}
                className="h-10 w-10 text-white/50 hover:text-red-400">✕</button>
            </span>
          </div>
        ))}
        <p className="mt-2 text-xs text-white/60">
          {locale === "en" ? "Use + to rent more than one of the same product" : "Brug + til at leje flere af samme produkt"}
        </p>
      </div>
    );
  }

  function OrdreLinjer() {
    return <>{ordreLinjer.map(g => (
      <div key={g.id} className="flex justify-between gap-3 text-sm text-white/70">
        <span>{g.antal > 1 ? `${g.antal} × ${g.navn}` : g.navn}</span><span className="shrink-0">{g.pris} kr</span>
      </div>
    ))}</>;
  }

  /* ── Price Summary (reused) ── */
  function PriceSummary() {
    return (
      <div className="glass rounded-2xl p-5">
        {summer && (
          <div className="mb-3 flex items-center gap-2 rounded-lg bg-amber-500/10 border border-amber-500/20 px-3 py-2 text-xs font-semibold text-amber-400">
            <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-black">{summerLabel.badge}</span>
            {summerLabel.banner}
          </div>
        )}
        <OrdreLinjer />
        {coupon && (
          <div className="flex justify-between text-sm text-emerald-400">
            <span>{coupon.code}</span>
            <span>−{coupon.pct}%</span>
          </div>
        )}
        {outsideFee > 0 && <div className="mt-3 flex justify-between gap-3 text-sm text-amber-900"><span>{outsideFeeLabel(locale)}</span><span>{outsideFee} kr</span></div>}
        <div className="mt-3 flex justify-between border-t border-white/10 pt-3 text-lg font-bold">
          <span>{s.total}</span>
          <span className={summer ? "text-amber-400" : "text-brand-400"}>
            {(summer || coupon) && <span className="text-sm line-through text-white/30 mr-2 font-normal">{totalBeforeDiscount} kr</span>}
            {total} kr
          </span>
        </div>
        <p className="mt-1 text-right text-xs text-white/30">{payMethod === "online" ? (locale === "en" ? "Paid online now" : "Betales online nu") : s.paidAtPickup}</p>
      </div>
    );
  }

  /*
   * Er siden hentet forfra på /?kvittering=NR, findes der ingen levende
   * tilstand at bygge den rige visning af. Så viser vi kvitteringen fra det,
   * der blev gemt, samme oplysninger, og den der kan printes.
   */
  if (done && kvittering && !speaker) {
    return <Kvitteringsside data={kvittering} locale={locale} s={s} />;
  }

  if (done) {
    const orderItems = kvitteringsLinjer();

    return (
      <section id={inDrawer ? undefined : "book"} className="relative overflow-hidden">
        {!inDrawer && (
          <>
            {speakers.map((sd) => (
              <div
                key={sd.id}
                className="fixed inset-0 bg-cover bg-center transition-opacity duration-700"
                style={{ backgroundImage: `url(${sd.mood})`, opacity: speaker === sd.id ? 0.5 : 0 }}
              />
            ))}
            <div className="fixed inset-0 bg-gradient-to-b from-[#07060b]/50 via-[#07060b]/60 to-[#07060b]/90" />
          </>
        )}

        <div id="kvittering" className={inDrawer ? "relative z-20 mx-auto max-w-lg px-4 py-6" : "relative z-20 mx-auto max-w-lg px-4 py-16"}>
          <style>{PRINT_CSS}</style>
          {/* Success header */}
          <div className="text-center mb-8">
            <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-full bg-green-500/20">
              <svg className="h-10 w-10 text-green-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h2 className="text-3xl font-bold">{s.successTitle}</h2>
            <p className="mt-3 text-white/50">
              {s.successEmailSent} <strong className="text-white">{form.email}</strong>
            </p>
            {ordreNr && (
              <p className="mt-2 text-sm text-white/40">
                {s.orderNumber} <span className="font-mono text-white/70">{ordreNr}</span>
              </p>
            )}
            {/* Den vigtigste linje på siden: kunder bestiller igen, fordi de er
                i tvivl om, om det gik igennem */}
            <p className="mt-4 rounded-xl bg-green-500/10 px-4 py-3 text-sm text-green-200/90">
              {s.noNeedToRebook}
            </p>
            {/* Og lige så vigtigt: at det her IKKE er den endelige bekræftelse */}
            <p className="mt-2 rounded-xl bg-amber-500/10 px-4 py-3 text-sm text-amber-200/90">
              <strong>{s.notFinalTitle}</strong> {s.notFinalBody}
            </p>
            <button
              type="button"
              onClick={() => window.print()}
              className="no-print mt-4 rounded-xl border border-white/15 px-4 py-2 text-sm text-white/60 transition hover:border-white/30 hover:text-white"
            >
              {s.printReceipt}
            </button>
          </div>

          {/* Status card */}
          <div className="glass rounded-2xl p-5 mb-4">
            <div className="flex items-center gap-3">
              <div className="relative flex h-3 w-3 shrink-0">
                <span className="absolute inline-flex h-full w-full rounded-full bg-brand-400 opacity-75 animate-ping" />
                <span className="relative inline-flex h-3 w-3 rounded-full bg-brand-400" />
              </div>
              <div>
                <p className="font-medium text-white">{s.successChecking}</p>
                <p className="text-sm text-white/40">{s.successCheckingDesc}</p>
              </div>
            </div>
          </div>

          {/* Order details */}
          <div className="glass rounded-2xl overflow-hidden mb-4">
            {/* Product preview */}
            <div className="flex items-center gap-4 bg-white/[0.02] p-4">
              <img loading="lazy" decoding="async" src={isEffectsOnly ? effectsImage : selectedRental?.image ?? selectedSpeaker?.product} srcSet={thumbSrcSet(isEffectsOnly ? effectsImage : selectedRental?.image ?? selectedSpeaker?.product)} sizes={THUMB_IMAGE_SIZES} alt={isEffectsOnly ? effectsLabel : rentalName ?? `${selectedSpeaker?.name ?? "Højtalerpakke"}`} className="h-16 w-16 object-contain rounded-lg" />
              <div>
                <p className="font-semibold">{isEffectsOnly ? effectsLabel : isRentalOnly ? rentalName : `${selectedSpeaker?.name}${s.speakerSuffix}`}</p>
                <p className="text-sm text-white/40">{isEffectsOnly ? addons.filter((a) => selectedAddons.includes(a.id) && !DELIVERY_IDS.includes(a.id)).map((a) => a.label).join(" + ") : isRentalOnly ? "" : `${selectedSpeaker?.size}, ${selectedSpeaker?.capacity}`}</p>
              </div>
            </div>

            <div className="p-5 space-y-3">
              {/* Dates */}
              <div className="flex items-center gap-3 text-sm">
                <svg className="h-4 w-4 shrink-0 text-white/30" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
                </svg>
                <span className="text-white/70">{periodLabel}</span>
              </div>

              {/* Pickup/delivery */}
              <div className="flex items-center gap-3 text-sm">
                <svg className="h-4 w-4 shrink-0 text-white/30" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
                </svg>
                <span className="text-white/70">
                  {hasDelivery && deliveryAddress
                    ? `${s.successDelivery} ${deliveryAddress}`
                    : `${s.successPickup} ${pickupAddress}`}
                </span>
              </div>

              {/* Contact */}
              <div className="flex items-center gap-3 text-sm">
                <svg className="h-4 w-4 shrink-0 text-white/30" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0" />
                </svg>
                <span className="text-white/70">{form.name} &middot; {form.phone}</span>
              </div>

              {/* Line items */}
              <div className="border-t border-white/10 pt-3 mt-3 space-y-1.5">
                {orderItems.map((item, i) => (
                  <div key={i} className="flex justify-between text-sm">
                    <span className="text-white/50">{item.label}</span>
                    <span className="text-white/70">{item.value}</span>
                  </div>
                ))}
              </div>

              {/* Total */}
              <div className="flex justify-between border-t border-white/10 pt-3 text-lg font-bold">
                <span>{s.total}</span>
                <span className="text-brand-400">{total} kr</span>
              </div>
              <p className="text-right text-xs text-white/30">{s.paidAtPickupFull}</p>
            </div>
          </div>

          {/* Included info */}
          <div className="glass rounded-2xl p-4 text-sm text-white/40">
            <p className="font-medium text-white/60 mb-2">{s.successIncluded}</p>
            <ul className="space-y-1">
              <li>{s.successCables}</li>
              {speaker === "festival" && <li>{s.successStands}</li>}
              {hasLights && <li>{s.successLightBar}</li>}
            </ul>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section id={inDrawer ? undefined : "book"} className="relative">
      {!inDrawer && (
        <>
          {/* ── Fixed mood background ── */}
          <div
            className="fixed inset-0 bg-cover bg-center transition-opacity duration-700"
            style={{ backgroundImage: "url(/images/hero.webp)", opacity: speaker === null ? 0.5 : 0 }}
          />
          {speakers.map((sd) => (
            <div
              key={sd.id}
              className="fixed inset-0 bg-cover bg-center transition-opacity duration-700 ease-in-out"
              style={{ backgroundImage: `url(${sd.mood})`, opacity: speaker === sd.id ? 0.5 : 0 }}
            />
          ))}
          <div className="fixed inset-0 bg-gradient-to-b from-[#07060b]/50 via-[#07060b]/60 to-[#07060b]/90" />
        </>
      )}

      {hasLights && <LightBar />}


      {/* ── Content ── */}
      <div className={variant === "page" ? "relative z-20 mx-auto max-w-2xl px-4 py-4 pb-16" : inDrawer ? "relative z-20 mx-auto max-w-lg px-4 py-4 pb-16" : "relative z-20 mx-auto max-w-lg px-4 py-12 sm:py-24"}>
        {tilbudNr !== null && step < 4 && (
          <div className="mb-5 rounded-xl border border-brand-500/30 bg-brand-500/10 px-4 py-3 text-sm text-white/80">
            <strong className="text-white">{locale === "en" ? `Offer no. ${tilbudNr}` : `Tilbud nr. ${tilbudNr}`}</strong>{" "}
            {locale === "en"
              ? "is in your cart. Change quantities, add more or remove items before you pay."
              : "ligger i kurven. Ret antal, læg mere til eller fjern noget, før I betaler."}
          </div>
        )}
        {tilbudFejl && (
          <div className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
            {locale === "en"
              ? "We could not load your offer. Open the link from the email again, or call us."
              : "Vi kunne ikke hente jeres tilbud. Åbn linket fra mailen igen, eller ring til os."}
          </div>
        )}
        {tomKurv ? (
          <div className="space-y-5 py-16 text-center">
            <h2 className="text-2xl font-bold">{s.emptyCartTitle}</h2>
            <p className="mx-auto max-w-md text-white/50">{s.emptyCartBody}</p>
            <Link
              href={localizedHref("/av-udstyr", locale)}
              className="inline-block rounded-full bg-brand-500 px-6 py-3 font-semibold text-black transition hover:bg-brand-400"
            >
              {s.emptyCartCta}
            </Link>
          </div>
        ) : (
          <>
        {/* Progress */}
        <div className="mb-8 flex items-center justify-center gap-2">
          {[1, 2, 3, 4].map((st) => (
            <div
              key={st}
              className={`h-2 rounded-full transition-all duration-300 ${
                st === step ? "w-8 bg-brand-500" : st < step ? "w-8 bg-brand-700" : "w-8 bg-white/10"
              }`}
            />
          ))}
        </div>

        {/* Step 1: Speaker */}
        {step === 1 && (
          <div className="space-y-4">
            <h2 className="text-center text-2xl font-bold">{s.step1Title}</h2>
            {/* Kommer man hertil med noget i kurven, skal det stå her — ellers
                ligner et nyt valg en ombytning, og kunden tror det første er væk */}
            {cartCount > 0 && (
              <>
                <p className="text-center text-sm text-white/50">
                  {locale === "en" ? "Pick more for your cart, or go back to the dates." : "Vælg mere til kurven, eller gå tilbage til datoerne."}
                </p>
                <KurvListe />
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="rounded-full border border-brand-500/30 bg-brand-500/10 px-4 py-1.5 text-sm font-semibold text-brand-400 transition hover:bg-brand-500/20"
                  >
                    {locale === "en" ? "Back to dates" : "Tilbage til datoerne"}
                  </button>
                </div>
              </>
            )}

            <PickupInfo locale={locale} />

            <div className="space-y-4">
              {speakers.map((sp) => {
                return (
                  <button
                    key={sp.id}
                    onClick={() => vælgProdukt(sp.id)}
                    className={`group w-full overflow-hidden rounded-2xl text-left transition active:scale-[0.98] ${
                      speaker === sp.id ? "glass-selected" : "glass hover:border-white/20"
                    }`}
                  >
                    <div className="relative h-48 overflow-hidden bg-[#0d0c12]">
                      <img loading="lazy" decoding="async"
                        src={sp.product}
                        srcSet={thumbSrcSet(sp.product)}
                        sizes={THUMB_IMAGE_SIZES}
                        alt={sp.name}
                        className="h-full w-full object-contain p-4 transition-transform duration-500 group-hover:scale-110"
                      />
                      <div className="absolute bottom-4 right-4 text-right">
                        {summer && (
                          <div className="flex items-center justify-end gap-2 mb-1">
                            <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-bold text-black">{summerLabel.badge}</span>
                            <span className="text-lg text-white/40 line-through">{sp.price},-</span>
                          </div>
                        )}
                        <p className={`text-3xl font-bold ${summer ? "text-amber-400" : "text-brand-400"}`}>{summer ? applyDiscount(sp.price) : sp.price},-</p>
                        <p className="text-xs text-white/60">{s.fromPerWeekend}</p>
                      </div>
                    </div>
                    <div className="p-5">
                      <div className="flex items-center gap-2">
                        <h3 className="text-xl font-semibold">{sp.name}</h3>
                        {sp.power === "batteri" && (
                          <span className="rounded-full bg-green-500/15 px-2 py-0.5 text-[11px] font-semibold text-green-400">
                            🔋 {s.batteryBadge}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/50">
                        <span>{sp.size}</span>
                        <CapacityBadge level={capacityLevel(sp.id)} label={sp.capacity} />
                      </div>
                      <p className="mt-2 text-sm text-white/40">{sp.desc}</p>
                      <p className="mt-1 text-xs text-white/30">{sp.extra}</p>
                      <p className="mt-2 text-xs text-brand-400/70">
                        {s.cablesIncluded}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Effects-only shortcuts (lights / fog without speakers) */}
            <div className="space-y-2">
              <p className="text-center text-sm text-white/40">{s.effectsOnlyTitle}</p>
              <div className="grid grid-cols-2 gap-3">
                {/* Lights only */}
                <button
                  onClick={() => vælgKunEffekt("lys")}
                  className="rounded-xl border border-dashed border-white/15 p-3 text-center transition active:scale-[0.98] hover:border-brand-500/40 hover:bg-white/[0.02]"
                >
                  <img loading="lazy" decoding="async" src="/images/product-lys-v4-white.webp" srcSet={thumbSrcSet("/images/product-lys-v4-white.webp")} sizes={THUMB_IMAGE_SIZES} alt="Lysbar med LED-lamper og centereffekt" className="mx-auto h-12 w-12 object-contain rounded-lg" />
                  <p className="mt-2 text-sm font-medium text-white/70">
                    {lysAddon?.label}
                  </p>
                  <p className={`text-sm ${summer ? "text-amber-400" : "text-brand-400"}`}>
                    {summer ? <><span className="line-through text-white/30 mr-1">{s.fromShort} {lysAddon?.price ?? 500},-</span>{s.fromShort} {applyDiscount(lysAddon?.price ?? 500)},-</> : <>{s.fromShort} {lysAddon?.price ?? 500},-</>}
                  </p>
                </button>

                {/* Fog only */}
                <button
                  onClick={() => vælgKunEffekt("rog")}
                  className="rounded-xl border border-dashed border-white/15 p-3 text-center transition active:scale-[0.98] hover:border-brand-500/40 hover:bg-white/[0.02]"
                >
                  <img loading="lazy" decoding="async" src="/images/product-rog-v2-white.webp" srcSet={thumbSrcSet("/images/product-rog-v2-white.webp")} sizes={THUMB_IMAGE_SIZES} alt="Røgmaskine til fest" className="mx-auto h-12 w-12 object-contain rounded-lg" />
                  <p className="mt-2 text-sm font-medium text-white/70">
                    {rogAddon?.label}
                  </p>
                  <p className={`text-sm ${summer ? "text-amber-400" : "text-brand-400"}`}>
                    {summer ? <><span className="line-through text-white/30 mr-1">{s.fromShort} {rogAddon?.price ?? 250},-</span>{s.fromShort} {applyDiscount(rogAddon?.price ?? 250)},-</> : <>{s.fromShort} {rogAddon?.price ?? 250},-</>}
                  </p>
                </button>
              </div>
              <p className="text-center text-xs text-white/30">{s.effectsOnlyDesc}</p>
            </div>

            {/* Andet udstyr (lys, AV m.m.), så alle produkter kan vælges direkte */}
            {rentalProducts.length > 0 && (
              <div className="space-y-2 pt-2">
                <p className="text-center text-sm text-white/40">{s.otherEquipmentTitle}</p>
                <div className="grid grid-cols-2 gap-3">
                  {rentalProducts.filter((rp) => !rp.bundle).map((rp) => (
                    <button
                      key={rp.id}
                      onClick={() => vælgProdukt(rp.id)}
                      className={`rounded-xl border p-3 text-center transition active:scale-[0.98] ${
                        speaker === rp.id
                          ? "border-brand-500 bg-brand-500/10"
                          : "border-white/15 border-dashed hover:border-brand-500/40 hover:bg-white/[0.02]"
                      }`}
                    >
                      <img loading="lazy" decoding="async" src={rp.image} srcSet={thumbSrcSet(rp.image)} sizes={THUMB_IMAGE_SIZES} alt={locale === "en" ? rp.name_en : rp.name_da} className="mx-auto h-16 w-16 object-contain rounded-lg" />
                      <p className="mt-2 text-sm font-medium text-white/70">
                        {locale === "en" ? rp.name_en : rp.name_da}
                      </p>
                      <p className="text-sm text-brand-400">{rp.price},-</p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Step 2: Date picker */}
        {step === 2 && (
          <div className="space-y-4">
            <h2 className="text-center text-2xl font-bold">{s.step2Title}</h2>
            <p className="text-center text-sm text-white/50">
              {s.step2Desc}
            </p>

            {/* Hvad booker du? */}
            {(selectedSpeaker || selectedRental || isEffectsOnly) && (
              <div className="flex items-center justify-center">
                <button
                  onClick={() => setStep(1)}
                  className="flex items-center gap-2 rounded-full border border-brand-500/30 bg-brand-500/10 px-4 py-1.5 text-sm font-semibold text-brand-400 transition hover:bg-brand-500/20"
                >
                  {(selectedSpeaker?.product || selectedRental?.image || isEffectsOnly) && (
                    <img loading="lazy" decoding="async" src={isEffectsOnly ? effectsImage : (selectedSpeaker?.product ?? selectedRental?.image)} srcSet={thumbSrcSet(isEffectsOnly ? effectsImage : (selectedSpeaker?.product ?? selectedRental?.image))} sizes={THUMB_IMAGE_SIZES} alt="" className="h-6 w-6 rounded object-contain" />
                  )}
                  {isEffectsOnly
                    ? effectsLabel
                    : (selectedSpeaker?.name ?? rentalName)}
                  <svg className="h-3.5 w-3.5 opacity-60" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
                </button>
              </div>
            )}

            {/* Ligger der allerede noget i kurven, skal det stå her — ellers ser
                det ud, som om den nye vare har erstattet den første */}
            <KurvListe />

            {/* Produktinfo: beskrivelse + indhold, især vigtigt for pakker */}
            {(selectedRental || selectedSpeaker) && (
              <div className="glass rounded-2xl p-4">
                <div className="flex items-start gap-4">
                  <img loading="lazy" decoding="async"
                    src={selectedSpeaker?.product ?? selectedRental?.image}
                    srcSet={thumbSrcSet(selectedSpeaker?.product ?? selectedRental?.image)}
                    sizes={THUMB_IMAGE_SIZES}
                    alt=""
                    className="h-20 w-20 shrink-0 rounded-xl bg-[#0d0c12] object-contain p-1"
                  />
                  <div className="min-w-0">
                    <p className="text-sm text-white/60">
                      {selectedSpeaker
                        ? selectedSpeaker.desc
                        : locale === "en"
                          ? selectedRental?.desc_en ?? selectedRental?.desc_da
                          : selectedRental?.desc_da}
                    </p>
                    <p className="mt-1.5 text-lg font-bold text-brand-400">
                      {speakerPrice},-<span className="ml-1 text-xs font-normal text-white/40">{s.fromPerWeekend.replace("fra ", "").replace("from ", "")}</span>
                    </p>
                  </div>
                </div>
                {selectedRental?.bundle?.parts?.length ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                    {selectedRental.bundle.parts.map((part, i) => {
                      const partPage =
                        catalog.speakers.find((x) => x.id === part.productId)?.page ??
                        catalog.addons.find((x) => x.id === part.productId)?.page ??
                        catalog.rentalProducts.find((x) => x.id === part.productId)?.page;
                      const label = locale === "en" ? part.label_en : part.label_da;
                      const chip = (
                        <span className={`rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs text-white/85 ${partPage ? "transition hover:border-brand-500/50 hover:text-brand-400" : ""}`}>
                          {label}
                          <span className="ml-1 text-white/35">{part.price},-</span>
                        </span>
                      );
                      return (
                        <span key={part.productId} className="contents">
                          {i > 0 && <span className="text-xs text-brand-400/80">+</span>}
                          {partPage ? <a href={partPage}>{chip}</a> : chip}
                        </span>
                      );
                    })}
                  </div>
                ) : (selectedRental?.contents?.length || selectedSpeaker?.contents?.length) ? (
                  <ul className="mt-3 grid grid-cols-1 gap-1.5 border-t border-white/10 pt-3 sm:grid-cols-2">
                    {(selectedRental?.contents ?? selectedSpeaker?.contents ?? []).map((item) => (
                      <li key={item} className="flex items-start gap-2 text-sm text-white/70">
                        <svg className="mt-0.5 h-4 w-4 shrink-0 text-brand-400" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                        </svg>
                        {item}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            )}

            <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
              <strong>{locale === "en" ? "Pickup and return: " : "Afhentning og aflevering: "}</strong>{pickupAddress}
            </p>
            <MiniCalendar
              pickupDate={pickupDate}
              returnDate={returnDate}
              onSelectDate={handleDateSelect}
              locale={locale}
              hours={hours}
            />

            <div className="glass rounded-xl p-4 text-sm">
              <div className="flex justify-between">
                <span className="text-white/50">{s.pickup}</span>
                <span className={pickupDate ? "text-white font-medium" : "text-white/30"}>
                  {pickupDate ? formatDate(pickupDate) : s.selectDate}
                </span>
              </div>
              {TIDSVALG_AKTIVT && pickupDate &&
                (kørselsveje.out ? (
                  <p className="mt-2 text-xs text-white/30">{s.timeDelivered}</p>
                ) : (
                  <TimeSlotPicker
                    hours={hours}
                    date={pickupDate}
                    value={pickupSlot}
                    onChange={setPickupSlot}
                    label={s.whenPickup}
                    hint={s.timeWeCall}
                    locale={locale}
                  />
                ))}
              <div className="flex justify-between mt-3">
                <span className="text-white/50">{s.returnLabel}</span>
                <span className={returnDate ? "text-white font-medium" : "text-white/30"}>
                  {returnDate ? formatDate(returnDate) : s.selectDate}
                </span>
              </div>
              {TIDSVALG_AKTIVT && returnDate &&
                (kørselsveje.back ? (
                  <p className="mt-2 text-xs text-white/30">{s.timeDelivered}</p>
                ) : (
                  <TimeSlotPicker
                    hours={hours}
                    date={returnDate}
                    value={returnSlot}
                    onChange={setReturnSlot}
                    label={s.whenReturn}
                    hint={s.timeWeCall}
                    locale={locale}
                  />
                ))}
              {/* Hele kurven, ikke kun hovedproduktet: fem varer i kurven og
                  "500 kr" hernede var det, Frederik reagerede på. Beløbet
                  følger − antal + med det samme, og linjen står også når
                  kurven kun har tilvalg (røgmaskine alene). */}
              {pickupDate && returnDate && cartCount > 0 && (
                <>
                  <div className="flex justify-between mt-3 pt-3 border-t border-white/10">
                    <span className="text-white/50">{s.price}, {locale === "en" ? "whole rental" : "hele lejeperioden"} ({rentalDays} {rentalDays === 1 ? s.day : s.days})</span>
                    <span className={outsideFee > 0 ? "text-white font-medium" : "text-brand-400 font-bold"}>{discountedSubtotal} kr</span>
                  </div>
                  {/* Gule datoer koster 200 kr pr. aftale; det skal stå for sig,
                      så varernes pris ikke ser forkert ud */}
                  {outsideFee > 0 && (
                    <>
                      <div className="flex justify-between mt-2 text-amber-900">
                        <span>{outsideFeeLabel(locale)}</span>
                        <span>{outsideFee} kr</span>
                      </div>
                      <div className="flex justify-between mt-2 pt-2 border-t border-white/10">
                        <span className="text-white/50">{s.total}</span>
                        <span className="text-brand-400 font-bold">{total} kr</span>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>

            {(soldOutMsg || qtyShortageMsg) && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/20 p-3 text-center text-sm text-red-400">
                {soldOutMsg || qtyShortageMsg}
              </div>
            )}

            <div className="flex gap-3 pt-2">
              <button onClick={prevStep} className="flex-1 rounded-xl border border-white/10 py-3 font-medium transition hover:bg-white/5">
                {s.back}
              </button>
              <button
                onClick={nextStep}
                disabled={!pickupDate || !returnDate || !!soldOutMsg || !!qtyShortageMsg}
                className="flex-1 rounded-xl bg-brand-500 py-3 font-semibold text-black transition hover:bg-brand-400 active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed"
              >
                {s.next}
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Addons */}
        {step === 3 && (
          <div className="space-y-4">
            <h2 className="text-center text-2xl font-bold">{s.step3Title}</h2>
            <p className="text-center text-sm text-white/50">{s.step3Desc}</p>

            <DeliveryPicker
              locale={locale}
              included={!!includedDelivery}
              includedDesc={
                orderHasDj
                  ? locale === "en"
                    ? "Delivery, setup and collection are in the DJ price."
                    : "Levering, opsætning og nedtagning er med i DJ-prisen."
                  : undefined
              }
              options={addons
                .filter((a) => DELIVERY_IDS.includes(a.id) && a.id !== "afhentning_retur")
                .map((a) => ({ id: a.id, label: a.label, desc: a.desc, price: a.price }))}
              value={deliveryChoice}
              onSelect={(id) => {
                setSelectedAddons((prev) => {
                  const rest = prev.filter((x) => !DELIVERY_IDS.includes(x));
                  return id ? [...rest, id] : rest;
                });
                if (!id) setDeliveryAddress("");
              }}
              address={deliveryAddress}
              onAddressChange={setDeliveryAddress}
              addressMissing={deliveryAddressMissing && showDeliveryError}
              pickupDate={pickupDate}
              returnDate={returnDate}
            />

            {pickupDate && !directions.out && <HandoverPicker hours={hours} date={dateKey(pickupDate)} value={pickupSlot} onChange={setPickupSlot} label={locale === "en" ? "Pickup time" : "Tid for afhentning"} locale={locale} address={pickupAddress} />}
            {returnDate && !directions.back && <HandoverPicker hours={hours} date={dateKey(returnDate)} value={returnSlot} onChange={setReturnSlot} label={locale === "en" ? "Return time" : "Tid for aflevering"} locale={locale} address={pickupAddress} />}
            {minimumError && <p role="alert" className="rounded-xl border border-amber-500/40 bg-amber-50 p-4 text-sm text-amber-900">{minimumError}</p>}

            {orderHasDj && <DjGearPicker locale={locale} value={selectedDjGear ?? ""} onChange={chooseDjGear}/>}
            {orderHasDj && (
              <DjLightsPicker
                locale={locale}
                value={selectedDjLight}
                onChange={chooseDjLight}
                hidden={selectedDjGear === "dj_pakke_stor"}
              />
            )}
            {orderHasDj && !selectedDjGear && <p role="alert" className="text-sm text-red-600">{locale==="en"?"Choose equipment for the DJ before continuing.":"Vælg gear til DJ’en før du fortsætter."}</p>}
            {/* Tilvalgene. Kun de fem mest relevante vises, resten kan foldes
                ud. Før stod otte tilvalg og seks krydssalg åbne på én gang, og
                så holder man op med at læse. Kørsel står ovenfor, fordi det er
                det spørgsmål kunden faktisk skal tage stilling til. */}
            <div className="space-y-2">
              {(() => {
                const q = addonSearch.trim().toLowerCase();
                const rang = (id: string) => {
                  const i = TILVALG_RELEVANS.indexOf(id);
                  return i === -1 ? TILVALG_RELEVANS.length : i;
                };
                const alle = visibleAddons
                  .filter((a) => !DELIVERY_IDS.includes(a.id))
                  .filter((a) => !STROEM_ADDON_IDS.includes(a.id))
                  .filter((a) => !(orderHasDj && isDjLight(a.id)))
                  .filter((a) => !q || a.label.toLowerCase().includes(q) || a.desc.toLowerCase().includes(q))
                  .sort((a, b) => rang(a.id) - rang(b.id));
                // Et valgt tilvalg skal blive stående, også når listen er foldet sammen
                return q || visAlleTilvalg
                  ? alle
                  : alle.filter((a, i) => i < ANTAL_SYNLIGE_TILVALG || selectedAddons.includes(a.id));
              })()
                .map((a) => {
                  const selected = selectedAddons.includes(a.id);
                  return (
                    <div key={a.id}>
                      <button
                        onClick={() => toggleAddon(a.id)}
                        className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition active:scale-[0.99] ${
                          selected ? "border-brand-500 bg-brand-500/10" : "border-white/10 bg-white/[0.03] hover:border-white/25"
                        }`}
                      >
                        <div
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                            selected ? "border-brand-500 bg-brand-500" : "border-white/20 bg-white/5"
                          }`}
                        >
                          {selected && (
                            <svg className="h-3.5 w-3.5 text-black" fill="none" stroke="currentColor" strokeWidth="3" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                            </svg>
                          )}
                        </div>
                        {a.image && (
                          <img loading="lazy" decoding="async" src={a.image} srcSet={thumbSrcSet(a.image)} sizes={THUMB_IMAGE_SIZES} alt="" className="h-10 w-10 shrink-0 rounded-lg bg-[#0d0c12] object-contain p-0.5" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold">{a.label}</p>
                          <p className="truncate text-xs text-white/40">{a.desc}</p>
                        </div>
                        <p className="shrink-0 text-right text-sm font-bold text-brand-400">
                          {a.id === DJ_ID ? `${djPris},-` : `+${a.price},-`}
                          {a.id === LYDMAND_ID && <span className="block text-[11px] font-normal text-white/40">{s.perHour}</span>}
                        </p>
                      </button>
                      {a.id === DJ_ID && selected && <DjHoursPicker value={djHours} onChange={setDjHours} locale={locale} date={pickupDate}/>}
                      {/* Lydmanden: timerne er antallet, og start/slut er en hjælp, ikke et krav */}
                      {a.id === LYDMAND_ID && selected && (
                        <div className="mt-2 rounded-xl border border-brand-500/30 bg-brand-500/5 p-3">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-sm text-white/70">{s.lydmandHours}</span>
                            {lydmandFraTil ? (
                              <span className="text-sm font-semibold tabular-nums">
                                {lydmandAntal} {lydmandAntal === 1 ? s.lydmandHour : s.lydmandHoursWord}
                              </span>
                            ) : (
                              <AntalVælger
                                antal={lydmandTimer}
                                onMinus={() => setLydmandTimer((t) => Math.max(1, t - 1))}
                                onPlus={() => setLydmandTimer((t) => Math.min(LYDMAND_MAX_TIMER, t + 1))}
                                locale={locale}
                              />
                            )}
                          </div>
                          <div className="mt-2 grid grid-cols-2 gap-2">
                            <label className="text-xs text-white/40">
                              {s.lydmandFrom}
                              <input
                                type="time"
                                value={lydmandFra}
                                onChange={(e) => setLydmandFra(e.target.value)}
                                className="mt-1 w-full rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-sm text-white focus:border-brand-500 focus:outline-none [color-scheme:dark]"
                              />
                            </label>
                            <label className="text-xs text-white/40">
                              {s.lydmandTo}
                              <input
                                type="time"
                                value={lydmandTil}
                                onChange={(e) => setLydmandTil(e.target.value)}
                                className="mt-1 w-full rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-sm text-white focus:border-brand-500 focus:outline-none [color-scheme:dark]"
                              />
                            </label>
                          </div>
                          <p className="mt-1.5 text-[11px] text-white/30">{s.lydmandTimesHint}</p>
                          <div className="mt-2 flex justify-between gap-3 border-t border-white/10 pt-2 text-sm">
                            <span className="text-white/60">{lydmandLabel}</span>
                            <span className="shrink-0 font-bold text-brand-400">{lydmandPris} kr</span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

              {/* Resten er ét tryk væk, ikke skjult, bare ikke i vejen */}
              {(() => {
                const antalSkjulte =
                  visibleAddons.filter((a) => !DELIVERY_IDS.includes(a.id) && !STROEM_ADDON_IDS.includes(a.id)).length -
                  ANTAL_SYNLIGE_TILVALG;
                if (visAlleTilvalg || addonSearch.trim() || antalSkjulte <= 0) return null;
                return (
                  <button
                    type="button"
                    onClick={() => setVisAlleTilvalg(true)}
                    className="w-full rounded-xl border border-dashed border-white/10 py-2 text-xs text-white/40 transition hover:border-white/25 hover:text-white/70"
                  >
                    {locale === "en" ? `Show all add-ons (${antalSkjulte} more)` : `Vis alle tilvalg (${antalSkjulte} mere)`}
                  </button>
                );
              })()}
            </div>

            {/*
              Strøm, prisarkets afsnit 4.

              Et sammenfoldet afsnit og ikke fem kort: en stikdåse til 25 kr
              skal ikke fylde lige så meget som lysbaren, men den skal være
              der — det er den, kunden opdager mangler, når teltet står tyve
              meter fra stikkontakten. Ingen billeder; en forlængerledning
              sælger ikke sig selv på et foto.
            */}
            {(() => {
              const stroem = STROEM_ADDON_IDS
                .map((id) => addons.find((a) => a.id === id))
                .filter((a): a is NonNullable<typeof a> => !!a);
              if (stroem.length === 0) return null;
              const valgte = stroem.filter((a) => selectedAddons.includes(a.id)).length;
              return (
                <details open={valgte > 0} className="rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2.5">
                  <summary className="flex cursor-pointer items-center justify-between gap-3 text-left">
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{s.stroemTitle}</span>
                      <span className="block truncate text-xs text-white/40">{s.stroemHint}</span>
                    </span>
                    <span className="shrink-0 text-xs text-brand-400">
                      {valgte > 0 ? `${valgte} ✓` : s.stroemOpen}
                    </span>
                  </summary>
                  <div className="mt-2 space-y-1.5">
                    {stroem.map((a) => {
                      const selected = selectedAddons.includes(a.id);
                      return (
                        <button
                          key={a.id}
                          onClick={() => toggleAddon(a.id)}
                          className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition active:scale-[0.99] ${
                            selected ? "border-brand-500 bg-brand-500/10" : "border-white/10 bg-white/[0.03] hover:border-white/25"
                          }`}
                        >
                          <span
                            className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border transition ${
                              selected ? "border-brand-500 bg-brand-500" : "border-white/20 bg-white/5"
                            }`}
                            style={{ height: 18, width: 18 }}
                          >
                            {selected && (
                              <svg className="h-3 w-3 text-black" fill="none" stroke="currentColor" strokeWidth="3" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                              </svg>
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm">{a.label}</span>
                            <span className="block truncate text-xs text-white/35">{a.desc}</span>
                          </span>
                          <span className="shrink-0 text-sm font-bold text-brand-400">+{a.price},-</span>
                        </button>
                      );
                    })}
                  </div>
                </details>
              );
            })()}

            {/* Søgningen finder resten af sortimentet, den hører hjemme
                efter de relevante tilvalg, ikke før dem */}
            <div className="relative">
              <svg className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <circle cx="11" cy="11" r="7" /><path d="m21 21-4.35-4.35" />
              </svg>
              <input
                type="search"
                value={addonSearch}
                onChange={(e) => setAddonSearch(e.target.value)}
                placeholder={s.addonSearchPlaceholder}
                className="w-full rounded-xl border border-white/10 bg-white/5 py-2.5 pl-10 pr-4 text-sm text-white placeholder:text-white/30 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
            </div>

            {/* Resten af sortimentet, vises ALTID, ikke kun når man søger.
                Tidligere skulle man gætte sig til at skrive i søgefeltet for at
                finde fx uplights, så kunder bookede kun ét produkt. */}
            {(() => {
              const q = addonSearch.trim().toLowerCase();
              const currentCategory =
                selectedRental?.category ?? (selectedSpeaker ? "lyd" : undefined);
              const pool = [
                ...speakers
                  .filter((sp) => sp.id !== speaker)
                  .map((sp) => ({ id: sp.id, name: sp.name, price: sp.price, image: sp.product, category: "lyd" })),
                ...rentalProducts
                  .filter((rp) => rp.id !== speaker && !rp.bundle)
                  .map((rp) => ({
                    id: rp.id,
                    name: locale === "en" ? rp.name_en : rp.name_da,
                    price: rp.price,
                    image: rp.image,
                    category: rp.category,
                  })),
              ];

              const matches = q
                ? pool.filter((p) => p.name.toLowerCase().includes(q))
                : // Uden søgning: samme kategori først, det er dér krydssalget ligger
                  [...pool].sort((a, b) => {
                    const rank = (x: typeof a) => (x.category === currentCategory ? 0 : 1);
                    return rank(a) - rank(b);
                  });
              // Uden en søgning foreslår vi ikke længere noget selv. Kunden har
              // allerede været igennem tilvalgslisten lige ovenfor, og de tre
              // forslag var den samme beslutning en gang til. Søger kunden
              // derimod aktivt, er svaret stadig relevant.
              if (!q) return null;
              const shown = matches.slice(0, 6);
              if (!shown.length) return null;

              return (
                <div className="space-y-2">
                  <p className="pt-1 text-sm text-white/40">
                    {locale === "en" ? "Search results" : "Søgeresultater"}
                  </p>
                  {shown.map((prod) => (
                    <button
                      key={prod.id}
                      onClick={() => {
                        setCartItems((prev) => [...prev, { productId: prod.id, name: prod.name, price: prod.price }]);
                        setAddonSearch("");
                      }}
                      className="flex w-full items-center gap-3 rounded-xl border border-dashed border-white/15 px-3 py-2.5 text-left transition hover:border-brand-500/40"
                    >
                      <img loading="lazy" decoding="async" src={prod.image} srcSet={thumbSrcSet(prod.image)} sizes={THUMB_IMAGE_SIZES} alt="" className="h-10 w-10 shrink-0 rounded-lg bg-[#0d0c12] object-contain p-0.5" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{prod.name}</p>
                        <p className="text-xs text-white/40">{s.addToCartHint}</p>
                      </div>
                      <p className="shrink-0 text-sm font-bold text-brand-400">+{prod.price},-</p>
                    </button>
                  ))}
                </div>
              );
            })()}

            <KurvListe />

            <PriceSummary />

            {qtyShortageMsg && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/20 p-3 text-center text-sm text-red-400">
                {qtyShortageMsg}
              </div>
            )}

            <div className="flex gap-3 pt-2">
              <button onClick={prevStep} className="flex-1 rounded-xl border border-white/10 py-3 font-medium transition hover:bg-white/5">
                {s.back}
              </button>
              <button
                onClick={() => {
                  if (deliveryAddressMissing) { setShowDeliveryError(true); return; }
                  if (qtyShortageMsg) return;
                  nextStep();
                }}
                disabled={!!minimumError || !!qtyShortageMsg}
                className="flex-1 rounded-xl bg-brand-500 py-3 font-semibold text-black transition hover:bg-brand-400 active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed"
              >
                {s.next}
              </button>
            </div>
            <button
              onClick={() => {
                if (deliveryAddressMissing) { setShowDeliveryError(true); return; }
                if (qtyShortageMsg) return;
                if (minimumError) return;
                nextStep();
              }}
              disabled={!!minimumError || !!qtyShortageMsg}
              className="w-full py-1 text-center text-sm text-white/40 underline underline-offset-4 transition hover:text-white/70 disabled:opacity-30 disabled:cursor-not-allowed"
            >
              {s.skipAddons}
            </button>
          </div>
        )}

        {/* Stripe Embedded Checkout */}
        {checkoutSecret && (
          <div className="space-y-4">
            <h2 className="text-center text-2xl font-bold">{locale === "en" ? "Payment" : "Betaling"}</h2>
            <p className="text-center text-sm text-white/50">
              {locale === "en" ? "Pay securely with card, powered by Stripe" : "Betal sikkert med kort, sikret af Stripe"}
            </p>
            <div id="stripe-checkout" className="overflow-hidden rounded-2xl bg-white" />
            <button
              onClick={() => { setCheckoutSecret(null); setSubmitting(false); }}
              className="w-full py-1 text-center text-sm text-white/40 underline underline-offset-4 transition hover:text-white/70"
            >
              {locale === "en" ? "Back (pay at pickup instead)" : "Tilbage (betal ved afhentning i stedet)"}
            </button>
          </div>
        )}

        {/* Step 4: Contact + Submit */}
        {!checkoutSecret && step === 4 && (
          <form id="booking-form" name="booking" onSubmit={handleSubmit} className="space-y-4">
            <h2 className="text-center text-2xl font-bold">{s.step4Title}</h2>
            <p className="text-center text-sm text-white/50">
              {s.step4Desc}
            </p>

            <div className="mt-6 space-y-3">
              <input
                required
                type="text"
                name="name"
                id="booking-name"
                autoComplete="name"
                placeholder={s.formName}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3.5 text-white placeholder:text-white/30 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
              <input
                type="text"
                name="organization"
                id="booking-company"
                autoComplete="organization"
                placeholder={s.formCompany}
                value={form.company}
                onChange={(e) => setForm({ ...form, company: e.target.value })}
                className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3.5 text-white placeholder:text-white/30 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
              <input
                required
                type="email"
                name="email"
                id="booking-email"
                autoComplete="email"
                inputMode="email"
                placeholder={s.formEmail}
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3.5 text-white placeholder:text-white/30 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
              <input
                required
                type="tel"
                name="tel"
                id="booking-phone"
                autoComplete="tel"
                inputMode="tel"
                placeholder={s.formPhone}
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3.5 text-white placeholder:text-white/30 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
              <textarea
                rows={3}
                name="comment"
                id="booking-comment"
                placeholder={s.formComment}
                value={form.comment}
                onChange={(e) => setForm({ ...form, comment: e.target.value })}
                className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3.5 text-white placeholder:text-white/30 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 resize-none"
              />

              <label className="flex items-start gap-3 cursor-pointer rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3.5 transition hover:border-white/20">
                <input
                  type="checkbox"
                  checked={newsletter}
                  onChange={(e) => setNewsletter(e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 rounded border-white/20 bg-white/5 text-brand-500 focus:ring-brand-500 accent-[#a3e635]"
                />
                <span className="text-sm text-white/60">
                  {locale === "en"
                    ? "Send me deals and news about new gear for rent (optional)"
                    : "Send mig tilbud og nyt om udstyr til leje (valgfrit)"}
                </span>
              </label>

              {/* GDPR art. 13: oplysningspligt ved indsamling af personoplysninger */}
              <p className="px-1 text-xs leading-relaxed text-white/35">
                {locale === "en" ? (
                  <>
                    We use your name, email and phone number to process your booking and send
                    you a confirmation. Read how we handle your data in our{" "}
                    <a href="/privatlivspolitik" target="_blank" rel="noopener noreferrer" className="text-brand-400 underline underline-offset-2 hover:text-brand-300">
                      privacy policy
                    </a>
                    . By booking you accept our{" "}
                    <a href="/lejevilkaar" target="_blank" rel="noopener noreferrer" className="text-brand-400 underline underline-offset-2 hover:text-brand-300">
                      rental terms
                    </a>
                    .
                  </>
                ) : (
                  <>
                    Vi bruger dit navn, din e-mail og dit telefonnummer til at behandle din
                    booking og sende dig en bekræftelse. Læs hvordan vi behandler dine
                    oplysninger i vores{" "}
                    <a href="/privatlivspolitik" target="_blank" rel="noopener noreferrer" className="text-brand-400 underline underline-offset-2 hover:text-brand-300">
                      privatlivspolitik
                    </a>
                    . Når du booker, accepterer du vores{" "}
                    <a href="/lejevilkaar" target="_blank" rel="noopener noreferrer" className="text-brand-400 underline underline-offset-2 hover:text-brand-300">
                      lejevilkår
                    </a>
                    .
                  </>
                )}
              </p>
            </div>

            {/* Order summary */}
            <div className="glass rounded-2xl p-5">
              {summer && (
                <div className="mb-3 flex items-center gap-2 rounded-lg bg-amber-500/10 border border-amber-500/20 px-3 py-2 text-xs font-semibold text-amber-400">
                  <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-black">{summerLabel.badge}</span>
                  {summerLabel.banner}
                </div>
              )}
              <OrdreLinjer />
              <div className="text-sm text-white/30"><span>{periodLabel}</span></div>
              {hasDelivery && deliveryAddress && (
                <div className="text-sm text-white/30">
                  {s.successDelivery}: {deliveryAddress}
                </div>
              )}
              {(!directions.out || !directions.back) && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                <strong>{locale === "en" ? "Meet us at: " : "Mødested: "}</strong>{pickupAddress}
              </p>}
              {/* Rabatkode */}
              <div className="mt-3 border-t border-white/10 pt-3">
                {coupon ? (
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-emerald-400">
                      {coupon.code} · −{coupon.pct}% {s.discountApplied}
                    </span>
                    <button
                      type="button"
                      onClick={() => { setCoupon(null); setCouponInput(""); }}
                      className="text-white/40 hover:text-white/70"
                      aria-label="Fjern rabatkode"
                    >
                      ✕
                    </button>
                  </div>
                ) : !visRabat ? (
                  /*
                   * Et åbent rabatfelt sender folk ud at lede efter en kode, de
                   * ikke har, og nogle vender ikke tilbage. Derfor en lille
                   * linje, der kun betyder noget for dem, der HAR en kode.
                   */
                  <button
                    type="button"
                    onClick={() => setVisRabat(true)}
                    className="text-xs text-white/30 underline underline-offset-2 transition hover:text-white/60"
                  >
                    {s.haveDiscountCode}
                  </button>
                ) : (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      autoFocus
                      value={couponInput}
                      onChange={(e) => { setCouponInput(e.target.value); setCouponError(false); }}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyCoupon(); } }}
                      placeholder={s.discountPlaceholder}
                      autoComplete="off"
                      className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm placeholder-white/30 focus:border-brand-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={applyCoupon}
                      disabled={couponChecking || !couponInput.trim()}
                      className="rounded-xl border border-white/10 px-4 py-2 text-sm text-white/70 transition hover:bg-white/5 disabled:opacity-40"
                    >
                      {couponChecking ? "…" : s.discountApply}
                    </button>
                  </div>
                )}
                {couponError && <p className="mt-1 text-xs text-red-400">{s.discountInvalid}</p>}
              </div>
              {outsideFee > 0 && <div className="mt-3 flex justify-between gap-3 text-sm text-amber-900"><span>{outsideFeeLabel(locale)}</span><span>{outsideFee} kr</span></div>}
              {minimumError && <p role="alert" className="mt-3 text-sm text-amber-900">{minimumError}</p>}
              <div className="mt-3 flex justify-between border-t border-white/10 pt-3 text-lg font-bold">
                <span>{s.total}</span>
                <span className={summer ? "text-amber-400" : "text-brand-400"}>
                  {(summer || coupon) && <span className="text-sm line-through text-white/30 mr-2 font-normal">{totalBeforeDiscount} kr</span>}
                  {total} kr
                </span>
              </div>
              <p className="mt-1 text-right text-xs text-white/30">
                {payMethod === "online" ? (locale === "en" ? "Paid securely online" : "Betales sikkert online") : s.paidAtPickup}
              </p>
            </div>

            {/* Betalingsvalg */}
            <div className="glass rounded-2xl p-4 space-y-2">
              <p className="text-sm font-semibold text-white/70">{locale === "en" ? "Payment" : "Betaling"}</p>
              {([
                { id: "online" as const, label: locale === "en" ? "Pay now with card" : "Betal nu med kort" },
                { id: "pickup" as const, label: locale === "en" ? "Pay at pickup" : "Betal ved afhentning" },
              ]).map((opt) => (
                <label key={opt.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 transition ${payMethod === opt.id ? "border-brand-500 bg-brand-500/10" : "border-white/10 hover:border-white/25"}`}>
                  <input
                    type="radio"
                    name="paymethod"
                    checked={payMethod === opt.id}
                    onChange={() => setPayMethod(opt.id)}
                    className="h-4 w-4 accent-[#ffd600]"
                  />
                  <span className="text-sm text-white/80">{opt.label}</span>
                </label>
              ))}
            </div>

            {qtyShortageMsg && (
              <p className="rounded-xl bg-red-500/10 p-3 text-center text-sm text-red-400">
                {qtyShortageMsg}
              </p>
            )}

            {error && (
              <p className="rounded-xl bg-red-500/10 p-3 text-center text-sm text-red-400">
                {error}
              </p>
            )}

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={prevStep}
                className="flex-1 rounded-xl border border-white/10 py-3 font-medium transition hover:bg-white/5"
              >
                {s.back}
              </button>
              <button
                type="submit"
                disabled={submitting || !!qtyShortageMsg || !!minimumError}
                className="flex-1 rounded-xl bg-brand-500 py-3.5 font-semibold text-black transition hover:bg-brand-400 active:scale-95 disabled:opacity-50"
              >
                {submitting ? s.sending : payMethod === "online" ? (locale === "en" ? "Continue to payment" : "Videre til betaling") : s.sendBooking}
              </button>
            </div>
          </form>
        )}
          </>
        )}
      </div>
    </section>
  );
}
