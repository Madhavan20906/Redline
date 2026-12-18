/* Invented sample code for the Redline demo. Traced to SW-2 / TSR-2 (ASIL B). */
#include <stdint.h>

#define SOC_PERIOD_MS 10u

int16_t soc_estimate(int16_t nn_soc, int16_t kalman_soc, int nn_fault)
{
    return nn_fault ? kalman_soc : nn_soc;   /* D-2: Kalman fallback always present */
}
