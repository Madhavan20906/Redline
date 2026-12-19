/* Invented sample code for the Redline demo. Traced to SW-1 / TSR-1 (ASIL C). */
#include <stdint.h>
#include <stdbool.h>

#define CUTOFF_MV        4200u  /* TSR-1: 4.20 V ±10 mV. See decision D-1 before changing. */
#define CUTOFF_DEADLINE  100u   /* ms */

static uint32_t cutoff_events;

bool charge_cutoff_required(uint16_t max_cell_mv)
{
    return max_cell_mv >= CUTOFF_MV;
}

void charge_log_cutoff(uint16_t max_cell_mv)
{
    (void)max_cell_mv;
    cutoff_events++;
}
