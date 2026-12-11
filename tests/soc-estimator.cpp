#include "../firmware/moli3206_registers/soc_estimator.h"
#include <assert.h>
int main(){
 assert(socNeedsVoltageSeed(true,5,true,0)); // migrate old fake-full
 assert(!socNeedsVoltageSeed(true,5,false,0)); // preserve confirmed full
 assert(!socNeedsVoltageSeed(true,3.1f,true,1)); // reboot keeps counted charge
 assert(socNeedsVoltageSeed(false,0,false,1));
 assert(socNeedsVoltageSeed(true,NAN,false,1));
 uint16_t cells[]={3325,3325,3325,3325};
 assert(fabsf(socSeedAh(cells)-3.25f)<0.001f);
 cells[0]=3200;assert(fabsf(socSeedAh(cells)-1.0f)<0.001f);
 assert(socFromRestVoltage(2400)==0);assert(socFromRestVoltage(3650)==100);
 for(int mv=2500;mv<3600;mv++)assert(socFromRestVoltage(mv)<=socFromRestVoltage(mv+1));
}
