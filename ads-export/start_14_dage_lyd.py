#!/usr/bin/env python3
"""
Kør "Højtaler Udlejning - Search" i 14 dage for ca. 500 kr — kun lyd.

Philip, 9. december 2026: "Kan du bruge 500,- på ads for lejhøjtaler de næste
14 dage ish. Kun de centrale ting som højtalere, mic osv. — ikke noget okkult
med visuelt osv."

Kontoen stod helt stille: alle fire kampagner PAUSED, sidste forbrug i oktober.
Scriptet gør tre ting, i denne rækkefølge (budget før status, ellers kan
kampagnen nå at bruge det gamle 150 kr-budget op første dag):

  1. Dagsbudget 36 kr (14 dage × 36 = 504 kr) og slutdato 22. december, så
     kampagnen stopper af sig selv og ikke skal huskes.
  2. Pauser alle tændte annoncegrupper, der ikke handler om lyd: festlys,
     diskolys, discokugle, lyskæder, lysshow, uplights, røgmaskine,
     festudstyr, festudlejning, festpakker og "Lyd og lys". Tænder INGEN
     pausede grupper — de pausede lydgrupper (AG 7 Mikrofoner, AG 9 PA-anlæg
     m.fl.) blev pauset med vilje, se pausede-grupper-uden-volumen.
  3. Tænder kampagnen.

Det, der bliver ved at køre, er: Soundboks, Lille højtalerpakke, Højtalere,
Mikrofon, Trådløs/håndholdt mikrofon, Headset, Lydanlæg, Musikanlæg, Anlæg,
Lydudstyr, Lydudlejning, PA-anlæg, Speakerpakke og de to gamle AG 1/AG 4 plus
den engelske AG 8.

Kør DEREFTER ret_priser_fra_arket.py --apply: den retter de priser i
annoncerne, der ikke længere passer med sitet (Soundboks 695 → 595, Lille
højtalerpakke 595 → 395 osv.), og den rører kun TÆNDTE grupper — så den skal
køre efter dette script, ellers bygger den 70 nye annoncer i grupper, der
alligevel pauses.

Yderområder og Performance Max forbliver pausede.

Philip, 11. december: "Disse kan vel være OK: festlys, diskolys, discokugle,
lyskæder, lysshow, uplights." Med --med-lys regnes de seks lyskategorier som
kerne, og de 29 lysgrupper, der blev pauset 9. december (LYS_GRUPPER_9_DEC),
tændes igen. Røgmaskine, festudstyr, festudlejning, festpakker og "Lyd og lys"
er stadig uden for. Kør ret_priser_fra_arket.py --apply bagefter — lysgruppernes
annoncer bærer gamle priser (festlys "fra 395" mod 195, lysshow 1.140 mod 500).

  python3 ads-export/start_14_dage_lyd.py            # tørkørsel
  python3 ads-export/start_14_dage_lyd.py --apply
  python3 ads-export/start_14_dage_lyd.py --med-lys --apply
"""

from __future__ import annotations

import argparse
import logging
import os
import re
import sys

DEFAULT_CONFIG = os.path.expanduser("~/gitprojects/openocean-promo/google-ads.yaml")
CUSTOMER_ID = "4410207627"
CAMPAIGN_ID = 23973439325  # Højtaler Udlejning - Search
BUDGET_DKK = 36.0
SLUTDATO = "2026-12-22"  # 9.–22. december = 14 dage; sættes som end_date_time 23:59:59

# Byggerens grupper hedder "AAG12: <Kategori> — <søgefrase>". Disse kategorier er lyd.
KERNE_KATEGORIER = {
    "Soundboks 4",
    "Lille højtalerpakke",
    "Højtalere",
    "Mikrofon",
    "Trådløs mikrofon",
    "Håndholdt mikrofon",
    "Headset",
    "Lydanlæg",
    "Musikanlæg",
    "Anlæg",
    "Lydudstyr",
    "Lydudlejning",
    "PA-anlæg",
    "Speakerpakke trådløs 30-50",
}
# De gamle håndbyggede grupper, der også er lyd.
KERNE_GRUPPER = {
    "AG 1 - Højtalere & Lyd",
    "AG 4 - Soundboks",
    "AG 8 - Speaker rental Copenhagen",
}

# Lys, som Philip sagde ja til 11. dec. Kun med --med-lys.
LYS_KATEGORIER = {"Festlys", "Diskolys", "Discokugle", "Lyskæder", "Lysshow", "Uplights"}
LYS_GRUPPER = {"AG 2 — Festlys & diskokugle", "AG 5 - Lyskæder", "AG 6 - Uplights"}
# Præcis de lysgrupper scriptet pausede 9. dec — ikke AG 4 Discokugle, AG 10
# Lysshow eller AG 29 Lyspakke, som var pausede i forvejen af andre grunde
# (se pausede-grupper-uden-volumen).
LYS_GRUPPER_9_DEC = {
    "AAG115: Lyskæder — lej lyskæder til fest",
    "AAG116: Lyskæder — lej lyskæder til bryllup",
    "AAG139: Discokugle — lej diskokugle",
    "AAG140: Discokugle — leje af diskokugle",
    "AAG141: Discokugle — diskokugle leje",
    "AAG142: Discokugle — diskokugle udlejning",
    "AAG143: Diskolys — lej diskolys",
    "AAG144: Diskolys — leje af diskolys",
    "AAG145: Diskolys — diskolys leje",
    "AAG146: Diskolys — diskolys udlejning",
    "AAG147: Festlys — lej festlys",
    "AAG148: Festlys — leje af festlys",
    "AAG149: Festlys — festlys leje",
    "AAG150: Festlys — festlys udlejning",
    "AAG151: Lysshow — lej lysshow",
    "AAG152: Lysshow — lysshow leje",
    "AAG153: Uplights — lej uplight",
    "AAG154: Uplights — uplight leje",
    "AAG164: Festlys — lys til fest",
    "AAG45: Lyskæder — lej lyskæde",
    "AAG46: Lyskæder — leje af lyskæde",
    "AAG47: Lyskæder — lyskæde leje",
    "AAG48: Lyskæder — lyskæde udlejning",
    "AAG61: Festlys — lej lys",
    "AAG62: Festlys — leje af lys",
    "AAG63: Festlys — lys leje",
    "AAG64: Festlys — lys udlejning",
    "AG 2 — Festlys & diskokugle",
    "AG 5 - Lyskæder",
    "AG 6 - Uplights",
}

logger = logging.getLogger("start_14_dage_lyd")


def kategori(navn: str) -> str | None:
    m = re.match(r"^AAG\d+:\s*(.+?)\s+—\s+", navn)
    return m.group(1).strip() if m else None


def er_kerne(navn: str, med_lys: bool = False) -> bool:
    grupper = KERNE_GRUPPER | (LYS_GRUPPER if med_lys else set())
    kategorier = KERNE_KATEGORIER | (LYS_KATEGORIER if med_lys else set())
    if navn in grupper:
        return True
    k = kategori(navn)
    return k is not None and k in kategorier


def hent_tilstand(client):
    ga = client.get_service("GoogleAdsService")
    q = f"""
        SELECT campaign.resource_name, campaign.name, campaign.status,
               campaign.end_date_time, campaign.bidding_strategy_type,
               campaign_budget.resource_name, campaign_budget.amount_micros
        FROM campaign WHERE campaign.id = {CAMPAIGN_ID}
    """
    kamp = None
    for b in ga.search_stream(customer_id=CUSTOMER_ID, query=q):
        for r in b.results:
            kamp = dict(
                rn=r.campaign.resource_name, navn=r.campaign.name,
                status=r.campaign.status.name, slut=r.campaign.end_date_time,
                bud=r.campaign.bidding_strategy_type.name,
                budget_rn=r.campaign_budget.resource_name,
                budget=r.campaign_budget.amount_micros / 1_000_000,
            )
    q2 = f"""
        SELECT ad_group.resource_name, ad_group.name, ad_group.status, ad_group.cpc_bid_micros
        FROM ad_group
        WHERE campaign.id = {CAMPAIGN_ID} AND ad_group.status != 'REMOVED'
        ORDER BY ad_group.name
    """
    grupper = []
    for b in ga.search_stream(customer_id=CUSTOMER_ID, query=q2):
        for r in b.results:
            grupper.append(dict(rn=r.ad_group.resource_name, navn=r.ad_group.name,
                                status=r.ad_group.status.name,
                                bud=r.ad_group.cpc_bid_micros / 1_000_000))
    return kamp, grupper


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    ap = argparse.ArgumentParser(description="14 dages lyd-kampagne for ca. 500 kr.")
    ap.add_argument("--config", default=os.environ.get("GOOGLE_ADS_YAML", DEFAULT_CONFIG))
    ap.add_argument("--budget", type=float, default=BUDGET_DKK)
    ap.add_argument("--slutdato", default=SLUTDATO)
    ap.add_argument("--med-lys", action="store_true",
                    help="Regn de seks lyskategorier som kerne og tænd de 29 lysgrupper fra 9. dec igen.")
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    if not os.path.isfile(args.config):
        logger.error("Mangler credentials: %s", args.config)
        return 1
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", args.slutdato):
        logger.error("--slutdato skal være YYYY-MM-DD")
        return 1

    from google.ads.googleads.client import GoogleAdsClient
    from google.ads.googleads.errors import GoogleAdsException
    from google.protobuf.field_mask_pb2 import FieldMask

    client = GoogleAdsClient.load_from_storage(args.config)
    slut_tid = f"{args.slutdato} 23:59:59"
    kamp, grupper = hent_tilstand(client)
    if not kamp:
        logger.error("Fandt ikke kampagne %s", CAMPAIGN_ID)
        return 1

    taendte = [g for g in grupper if g["status"] == "ENABLED"]
    skal_pauses = [g for g in taendte if not er_kerne(g["navn"], args.med_lys)]
    bliver = [g for g in taendte if er_kerne(g["navn"], args.med_lys)]
    skal_taendes = [g for g in grupper if args.med_lys and g["status"] == "PAUSED"
                    and g["navn"] in LYS_GRUPPER_9_DEC]
    ukendte = sorted({kategori(g["navn"]) or g["navn"] for g in skal_pauses})
    if args.med_lys:
        mangler = LYS_GRUPPER_9_DEC - {g["navn"] for g in grupper}
        if mangler:
            logger.error("Lysgrupper findes ikke længere i kampagnen: %s", sorted(mangler))
            return 1

    print(f"\n{kamp['navn']}")
    print(f"  status      {kamp['status']}  →  ENABLED")
    print(f"  budget      {kamp['budget']:.0f} kr/dag  →  {args.budget:.0f} kr/dag")
    print(f"  slutdato    {kamp['slut'] or '(ingen)'}  →  {slut_tid}")
    print(f"  budgivning  {kamp['bud']} (uændret)")
    print(f"\n{len(bliver)} lydgrupper bliver ved at køre:")
    for g in bliver:
        print(f"    {g['navn']:<60} {g['bud']:>5.2f} kr")
    print(f"\n{len(skal_pauses)} grupper pauses ({', '.join(ukendte)}):")
    for g in skal_pauses:
        print(f"    {g['navn']}")
    if args.med_lys:
        print(f"\n{len(skal_taendes)} lysgrupper tændes igen:")
        for g in skal_taendes:
            print(f"    {g['navn']:<60} {g['bud']:>5.2f} kr")
    print(f"\n{len(grupper) - len(taendte)} grupper er allerede pausede og røres ikke.")
    print(f"\nForventet forbrug: {args.budget:.0f} kr × 14 dage ≈ {args.budget * 14:.0f} kr.")

    if not args.apply:
        print("\nTørkørsel — intet skrevet. Tilføj --apply.")
        return 0

    try:
        # 1. Budget og slutdato først.
        b_op = client.get_type("CampaignBudgetOperation")
        b_op.update.resource_name = kamp["budget_rn"]
        b_op.update.amount_micros = int(round(args.budget * 1_000_000))
        client.copy_from(b_op.update_mask, FieldMask(paths=["amount_micros"]))
        client.get_service("CampaignBudgetService").mutate_campaign_budgets(
            customer_id=CUSTOMER_ID, operations=[b_op])
        logger.info("Budget sat til %.0f kr/dag.", args.budget)

        # 2. Pauser de grupper, der ikke er lyd.
        if skal_pauses:
            ops = []
            for g in skal_pauses:
                op = client.get_type("AdGroupOperation")
                op.update.resource_name = g["rn"]
                op.update.status = client.enums.AdGroupStatusEnum.PAUSED
                client.copy_from(op.update_mask, FieldMask(paths=["status"]))
                ops.append(op)
            client.get_service("AdGroupService").mutate_ad_groups(
                customer_id=CUSTOMER_ID, operations=ops)
            logger.info("%d grupper pauset.", len(ops))

        # 2b. Tænd lysgrupperne fra 9. dec igen (kun --med-lys).
        if skal_taendes:
            ops = []
            for g in skal_taendes:
                op = client.get_type("AdGroupOperation")
                op.update.resource_name = g["rn"]
                op.update.status = client.enums.AdGroupStatusEnum.ENABLED
                client.copy_from(op.update_mask, FieldMask(paths=["status"]))
                ops.append(op)
            client.get_service("AdGroupService").mutate_ad_groups(
                customer_id=CUSTOMER_ID, operations=ops)
            logger.info("%d lysgrupper tændt.", len(ops))

        # 3. Slutdato og tænd.
        c_op = client.get_type("CampaignOperation")
        c_op.update.resource_name = kamp["rn"]
        # API'et (v23) kender kun end_date_time, ikke det gamle end_date.
        c_op.update.end_date_time = slut_tid
        c_op.update.status = client.enums.CampaignStatusEnum.ENABLED
        client.copy_from(c_op.update_mask, FieldMask(paths=["end_date_time", "status"]))
        client.get_service("CampaignService").mutate_campaigns(
            customer_id=CUSTOMER_ID, operations=[c_op])
        logger.info("Kampagnen tændt med slutdato %s.", args.slutdato)
    except GoogleAdsException as e:
        logger.error("Google Ads afviste (request_id %s):", e.request_id)
        for err in e.failure.errors:
            loc = ".".join(str(p.field_name) for p in err.location.field_path_elements)
            logger.error("  %s %s", err.message, f"({loc})" if loc else "")
        return 1

    # Læs tilbage — stol ikke på svaret.
    kamp2, grupper2 = hent_tilstand(client)
    taendte2 = [g for g in grupper2 if g["status"] == "ENABLED"]
    fejl = []
    if kamp2["status"] != "ENABLED":
        fejl.append(f"kampagnen står på {kamp2['status']}")
    if abs(kamp2["budget"] - args.budget) > 0.01:
        fejl.append(f"budgettet er {kamp2['budget']:.2f} kr")
    if not (kamp2["slut"] or "").startswith(args.slutdato):
        fejl.append(f"slutdatoen er {kamp2['slut']!r}")
    ikke_lyd = [g["navn"] for g in taendte2 if not er_kerne(g["navn"], args.med_lys)]
    if ikke_lyd:
        fejl.append(f"{len(ikke_lyd)} grupper uden for kernen er stadig tændte: {ikke_lyd[:3]}")
    if args.med_lys:
        slukkede_lys = [g["navn"] for g in grupper2
                        if g["navn"] in LYS_GRUPPER_9_DEC and g["status"] != "ENABLED"]
        if slukkede_lys:
            fejl.append(f"{len(slukkede_lys)} lysgrupper er stadig pausede: {slukkede_lys[:3]}")
    if fejl:
        for f in fejl:
            logger.error("Verifikation: %s", f)
        return 1
    print(f"\nVerificeret: ENABLED, {kamp2['budget']:.0f} kr/dag til {kamp2['slut']}, "
          f"{len(taendte2)} grupper tændt, {len(grupper2) - len(taendte2)} pausede.")
    print("Kør nu: python3 ads-export/ret_priser_fra_arket.py --apply")
    return 0


if __name__ == "__main__":
    sys.exit(main())
