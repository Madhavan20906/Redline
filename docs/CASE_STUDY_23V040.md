# Case study: a real battery-management software recall, through Redline

Redline's demo safety case is invented. This page puts one **real, public** recall next to it, to show the
kind of change Redline is for. Every statement is labelled with where it comes from.

| Label | Meaning |
|---|---|
| **VERIFIED** | Stated in NHTSA's public recall record (source below). Quoted, not paraphrased, where it matters. |
| **ASSUMPTION** | An engineering assumption made for this illustration. Not stated by NHTSA or the manufacturer. |
| **ILLUSTRATIVE** | A requirement written for this page, in the style of an ISO 26262 safety case. Not the manufacturer's. |
| **HYPOTHETICAL** | A software structure invented to show Redline's file and patch mapping. Not the real code. |

Nothing here describes Volkswagen's actual safety case, requirements, ASIL ratings, code or process. Redline
was not used on this vehicle.

## The recall (VERIFIED)

Source: NHTSA recalls API, `https://api.nhtsa.gov/recalls/campaignNumber?campaignNumber=23V040000`, read on
2026-12-20 (also mirrored at auto-recalls.justia.com/volkswagen/id-4/2021/23v040000).

| Field | Value from NHTSA |
|---|---|
| Campaign | 23V040000 (Volkswagen's number 97ZZ) |
| Manufacturer | Volkswagen Group of America, Inc. |
| Vehicles | 2021 Volkswagen ID.4; potential units affected **20,904** |
| Report received | 01/02/2023 in the API (1 February 2023 on the mirror) |
| Component | `ELECTRICAL SYSTEM:PROPULSION SYSTEM:TRACTION BATTERY:MANAGEMENT SYSTEM/ENERGY CONTROL MODULE (BMS/BECM):SOFTWARE` |
| Defect | "Software programing may cause the high voltage (HV) battery management control module to restart or the pulse inverter to deactivate." |
| Consequence | "A reset or deactivation may cause a loss of drive power, increasing the risk of a crash." |
| Remedy | "Dealers will update the HV battery management control unit and the pulse inverter control unit software, free of charge." Over-the-air: `false`. |

What this shows, using only the verified facts: a **software** defect in a **battery management** controller
had a **vehicle-level safety consequence** (loss of drive power), and the fix was **more software**, a
change to the same safety-relevant controller. That remedy change is exactly what Redline gates: it has to be
traced back to the hazard it touches, checked against past decisions, re-verified and signed by people before
it ships.

## An illustrative safety graph

```
H-A  Unintended loss of drive power while driving                    ILLUSTRATIVE (hazard wording from the VERIFIED consequence)
 └─ SG-A  Avoid unintended loss of propulsion          ASIL ?        ILLUSTRATIVE; ASIL is an ASSUMPTION (see below)
     └─ FSR-A  The BMS shall not open the HV contactors without a confirmed fault                ILLUSTRATIVE
         └─ TSR-A  A BMS controller restart shall restore the HV path within N ms             ILLUSTRATIVE
             └─ SW-A  BMS restart handling        files: src/bms/restart.c                     HYPOTHETICAL
                 ├─ T-A1  HIL: forced BMS reset while driving keeps propulsion                ILLUSTRATIVE
                 └─ T-A2  SIL: restart under diagnostic-request load                           ILLUSTRATIVE
```

* **ASSUMPTION: ASIL.** Loss of drive power at speed is commonly rated high in automotive hazard analyses,
  but NHTSA's record gives no ASIL, and Volkswagen's rating is not public. The test below runs the same graph
  with two assumed ratings (B and C) to show that Redline's required sign-offs follow the rating, whatever it is.
* **HYPOTHETICAL: code.** `src/bms/restart.c` and its trace-map entry are invented so `check_patch` has
  something to map. They are not Volkswagen's software.

## What Redline does with a remedy change on this graph

`test/case-study.test.ts` builds this graph in memory and runs the real engine. It checks that:

1. A change linked to `SW-A` (the remedy) walks up to `SG-A` and `H-A`, lists `T-A1` and `T-A2` to re-run,
   and requires the sign-offs for the assumed ASIL.
2. If the safety goal's ASIL were unknown (not yet rated), Redline does not guess: it reports an unresolved
   gap and approval stays blocked until someone rates it.
3. A what-if that cuts the link between the remedy and its requirement (`unlink SW-A TSR-A`) shows the
   change losing its path to the hazard, as a traceability loss, never as lower risk.
4. Removing the restart-under-load test (`remove T-A2`) shows it dropping out of re-verification and lists it
   as an invalid test. If both tests were gone, `SW-A` would have no test and approval would be blocked even
   with every signature in place.

These are the same rules Redline applies to the invented battery sample. The point is not that Redline would
have prevented this recall (nothing here supports that claim), but that a remedy to safety-relevant BMS
software is the kind of change that needs this traceability and sign-off, and that Redline produces it from
the safety case automatically.
