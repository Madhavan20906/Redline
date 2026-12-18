/* Invented sample code for the Redline demo. Traced to SW-3, which has no safety goal (deliberate gap). */
#include <stdint.h>

#define BALANCE_START_MV 25u

int balance_needed(uint16_t delta_mv) { return delta_mv > BALANCE_START_MV; }
