# EV-HIL-0412: HIL run 0412: charge cutoff at 4.20 V, 200 cycles

> Invented sample data for the Redline demo. Not from a real product, lab or supplier.

| Field | Value |
|---|---|
| Kind | verification-record |
| Result | passed |
| Revision | r3 |
| Date | 2026-11-28 |
| Code | `src/charge/cutoff.c` |

Cutoff triggered at 4.198-4.204 V on all 96 cells across 200 charge cycles; worst-case latency 71 ms (limit 100 ms). Bench: HIL-2, firmware 3.8.1.
