# EV-SIL-0098: SIL run 0098: SOC Kalman fallback on NN fault injection

> Invented sample data for the Redline demo. Not from a real product, lab or supplier.

| Field | Value |
|---|---|
| Kind | verification-record |
| Result | passed |
| Revision | r1 |
| Date | 2026-10-15 |
| Code | `src/soc/supervisor.c` |

Injected 40 neural-network faults; supervisor switched to the Kalman estimate within 2 cycles every time, SOC error stayed under 3%.
