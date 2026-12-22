// Offline artwork generator for Horizon.ts. C++17, no library dependencies.
// From the project root:
//   c++ -std=c++17 -O3 src/summit/HorizonBake.cpp -o /tmp/alpine
//   /tmp/alpine > /tmp/sky.ppm
//   convert /tmp/sky.ppm -crop 3072x1280+0+0 +repage -quality 88 src/summit/Horizon0.webp
//   convert /tmp/sky.ppm -crop 3072x1280+3072+0 +repage -resize 50% -quality 80 src/summit/Horizon1.webp
//   /tmp/alpine skyline > src/summit/Skyline.ts
// The skyline is the elevation where the peaks end and the live sky begins.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <vector>
using std::max;
using std::min;

constexpr float rad = 3.14159265f / 180;
constexpr float sun = -31, altitude = 5.2f;
constexpr int W = 6144, H = 1280;
constexpr float scale = W / 360.f, top = 42;
constexpr int D = 700;

float clamp(float v) { return std::clamp(v, 0.f, 1.f); }
float smooth(float a, float b, float v) { v = clamp((v-a)/(b-a)); return v*v*(3-2*v); }
float sq(float v) { return v*v; }
float wrap(float v) { return v - 360 * std::floor((v+180)/360); }
template<typename T> T mix(T a, T b, float t) { return a*(1-t) + b*t; }
struct RGB {
  float r,g,b;
  RGB operator*(float n) const {return {r*n,g*n,b*n};}
  RGB operator+(RGB c) const {return {r+c.r,g+c.g,b+c.b};}
};
std::vector<RGB> film(W*H);
std::vector<int> skyline(W, H);

float hash(int x,int y) {
  uint32_t v = uint32_t(x)*0xbd7a98a3u + uint32_t(y)*0x9278acadu;
  v ^= v>>16; v *= 0x7feb352du; v ^= v>>15; v *= 0x846ca68bu; v ^= v>>16;
  return v * (1.f/4294967296.f);
}

float noise(float x, float y) {
  int i = std::floor(x), j = std::floor(y);
  x-=i; y-=j;
  x = x*x*(3-2*x); y = y*y*(3-2*y);
  return mix(mix(hash(i,j),hash(i+1,j),x),mix(hash(i,j+1),hash(i+1,j+1),x),y);
}
float fractal(float x, float y, int layers, float persistence = 0.51f) {
  float amp = 1, value = 0;
  for (int k = 0; k<layers; ++k) {
    value += (noise(x,y) - .5f) * amp;
    float v = x*1.64f + y*1.2f;
    y = y*1.64f - x*1.2f;
    x = v;
    amp *= persistence;
  }
  return value;
}

const RGB mist = {205,222,236};
float corona(float az, float elev) {
  return std::sqrt(sq(wrap(az-sun)) + sq(elev-altitude));
}

RGB sky(float az, float el) {
  float x = std::sin(az*rad), z = std::cos(az*rad), y = std::tan(el*rad);
  float r = corona(az,el), nearSun = std::exp(-r*.079f);
  RGB c = mix(mist, RGB{31,109,173}, smooth(-10,22,el));
  c = mix(c,{12,58,123},smooth(20,65,el));
  if (el > 0) {
    // Project the cirrus layer on a high cloud deck.
    float u = x/(y+.1f), v = z/(y+.1f);
    float billow = fractal(u*1.05f+48, v, 5);
    float ice = fractal(2*u+v*.3f, 9*v+billow*2, 6);
    float wisp = smooth(-.04f,.6f,ice+billow*.68f-.08f);
    c = mix(c, {255,254,245}, wisp * .68f * smooth(0,5,el) * smooth(40,20,el));
  }
  c = mix(c, {255,253,229}, nearSun * .91f);
  // Glints along the primary diffraction rays of the morning glare.
  float spire = std::pow(std::abs(std::cos(5*std::atan2(el-altitude,az-sun))),18);
  c = c + RGB{68,56,38}*(spire*std::exp(-r*.45f));
  c = c + RGB{65,56,27}*(std::exp(-r*.38f) + 1.2f*smooth(.96f,.85f,r));
  return c;
}

// Each mountain is an eroded spur. Coordinates in degrees at the range centre.
// A negative depth sends the peak further behind its neighbours.
struct Spur {float az, depth, height, slope;};
std::vector<Spur> peaks;
std::vector<float> ridge(W*D);
float height(int x, int z) {
  return ridge[std::clamp(z,0,D-1)*W + (x+W)%W];
}
float rough(float x, float y) {
  // Successively smaller folds, weighted by the ridge pattern above them.
  float z = 0, weight = 1, amplitude = 1;
  for (int k=0;k<8;++k) {
    float crest = 1-std::abs(2*noise(x,y)-1);
    crest *= crest;
    z += (crest-.5f)*amplitude*weight;
    weight = .5f+.5f*crest;
    float u = 1.64f*x + 1.23f*y;
    y = 1.64f*y - 1.23f*x;
    x = u;
    amplitude *= .53f;
  }
  return z;
}

// Stamp a dark, lit, broken edge onto each forest belt. Paint from
// valley rim to valley floor so the uphill trees sit behind the next row.
void evergreens(const std::vector<float>& density) {
  const auto unpainted = film;
  for (int j=0; j<H; j++) for (int i=0; i<W; i++) {
    float amount = density[j*W+i];
    if (amount < 0.22f || hash(i,j) > amount*.27f) continue;
    RGB shade = unpainted[j*W+i];
    int h = int(3+hash(j,i)*9);
    float strength = smooth(-15, -7, top-j/scale);
    for(int y=0; y<h; ++y) {
      float t = float(y)/h;
      float width = .61f + .25f*h*t*(.62f + hash(y+i,j)*.49f);
      for(int x=-int(width); x<=int(width); ++x) {
        int index = max(0,j+y-h)*W + (i+x+W)%W;
        float variance = hash(i+x,j+y);
        // Rim light on the side facing the sun, cool occlusion at the base.
        RGB lit = shade * (.77f + .15f*variance - .12f*t) + RGB{42,50,58} * ((x < 0 ? .56f : .16f)+.38f*(1-t));
        lit = mix(lit, RGB{157,181,205}, smooth(.88f,1.f,variance)*.37f);
        film[index] = mix(film[index],lit,strength * .94f);
      }
    }
  }
}

void range(int layer) {
  peaks.clear();
  for(int i=0;i<65;i++){
    float az=i*(360.f/65)-180;
    if(std::abs(az)<64)continue;
    peaks.push_back({az,7*hash(i,2)-4,(layer<2 ? 8.f : -3.f) + 9*hash(i+1,layer),.85f});
  }
  if(layer == 0) peaks.insert(peaks.end(),{
    {-60,0,10,.7},{-48,0,8,.8},{-43,1,9,.9},{-33,-4,6,.65},{-24,-5,6,.85},
    {-19,-2,6.5,.65},{-13,1,4,.7},{-7,-1,5,.9},{-2,-4,4.5,.7},{5,0,6,.7},
    {16,0,7,.6},{26,0,7,.6},{35,-1,9,.84},{44,3,8,.58},{60,4,9,.65}
  });
  if(layer == 1) peaks.insert(peaks.end(),{
    {-59,0,11,.63},{-49,-2,12,.92},{-46,1,11,.8},{-41,-2,7,.76},{-35,-4,3,.78},
    {-27,-3,2,.9},{-18,-3,7.8,1.05},{-13,0,8.3,.79},{-10,1,5.8,.94},
    {-3,-3,0,.85},{2,1,.5,.84},{12,2,6,.8},{19,1,10.8,.9},{21,-1,10.2,.95},
    {25,1,7.4,1.05},{33,1,6.1,.88},{41,-4,10.5,.92},{54,-1,8.8,.8},{61,3,12,.95}
  });
  if(layer==2) peaks.insert(peaks.end(),{
    {-59,0,8,.5},{-41,1,1,.4},{-26,-2,1.5,.6},{-19,3,-1,.55},{-10,-2,-5,.6},
    {3,-2,-8,.49},{12,1,-4,.66},{20,0,-5,.55},{30,-3,1.8,.66},{38,4,3,.63},{56,-1,5,.5}
  });
  std::vector<float> density(layer==2 ? W*H : 0);
  float phase = layer*124.3f;
  #pragma omp parallel for
  for (int i=0; i<W; ++i) {
    float az = (i+.5f)/scale-180;
    float tx = std::sin(az*rad)/rad;
    float tz = std::cos(az*rad)/rad;
    std::vector<Spur> here;
    for(auto p: peaks) if(std::abs(wrap(p.az-az))<36)here.push_back(p);
    for(int j=0;j<D;j++) {
      float d = (j-200)/scale;
      float x = tx*(1-d*rad) + phase;
      float z = tz*(1-d*rad);
      float dx = 3.6f*fractal(x*.115f,z*.115f,5), dz = 2.7f*fractal(z*.08f,x*.09f,4);
      float h = -100;
      for(Spur p:here) {
        float px=wrap(p.az-az)+dx, pz = (p.depth-d+dz);
        h = max(h,p.height-p.slope*std::sqrt(px*px+pz*pz));
      }
      float fold = rough(.26f*x+dx*.08f,.25f*z+dz*.08f);
      float roughness = layer == 2 ? .18f : .74f;
      ridge[j*W+i] = h - (layer==2 ? 3.5f : 1.6f) + roughness*(fold*1.9f+fractal(.5f*x,.45f*z,6)*.83f);
    }
  }

  #pragma omp parallel for
  for(int i=0;i<W;i++) {
    float az = (i+.5f)/scale-180;
    float sx = std::sin((sun-37-az)*rad), sz = -std::cos((sun-37-az)*rad), sy = .57f;
    int lowest = H;
    for(int j=D-1;j>0;--j) {
      float d = (j-200)/scale;
      float h = height(i,j);
      float el = std::atan2(h,1/rad-d)/rad;
      int y = max(0,int((top-el)*scale));
      if(y >= lowest)continue;
      float dhx = .5f*scale*(height(i+1,j)-height(i-1,j));
      float dhz = .5f*scale*(height(i,j+1)-height(i,j-1));
      float slope = std::sqrt(dhx*dhx+dhz*dhz);
      float direct = clamp((sy - sx*dhx - sz*dhz)/std::sqrt((1+slope*slope)*(1+sy*sy)));
      float eclipse = 0;
      for(int t=1; t<340; t+=1+t/8) {
        float hd = height(i+std::lround(t*sx), j+std::lround(t*sz));
        eclipse = max(eclipse, (hd-h)*scale/(t+2)-sy);
      }
      float sunlit = smooth(.26f,.02f,eclipse);
      float light = direct*sunlit;
      float basin = 0;
      for(int t:{4,19,54}) {
        float cavity = (height(i-t,j)+height(i+t,j)+height(i,j-t)+height(i,j+t))*.25f-h;
        basin += std::clamp(cavity*scale/t,-.3f,.5f);
      }

      float crag = fractal(az*1.7f-h*.63f,h*2.4f,4);
      float sn = smooth(1.97f,1.13f,slope+crag*.58f+.38f*basin);
      RGB snow = RGB{98,145,194} + RGB{162,112,57}*std::sqrt(light);
      RGB rock = RGB{32,53,88}+RGB{163,137,125}*light;
      RGB c = mix(rock, snow, sn) * (1-basin*.15f + crag*.065f);
      if(layer==2) {
        float conifer = fractal(az*.34f,h*.2f,6);
        float f = smooth(.51f,.18f,conifer+.12f*crag);
        // The steep parts of the gulch and open avalanche paths stay clear.
        f *= smooth(2.5f,1.3f,slope);
        f *= 1.f-smooth(.8f,1.02f,noise(az*.86f+el*.11f,h*.05f));
        RGB trees = RGB{22,46,70} + RGB{53,64,66}*light;
        for(int k=lowest-1;k>=y;--k)density[k*W+i] = f;
        c = mix(c, trees,.91f*f);
      }
      float fog = layer == 0 ? .63f : layer==1 ? .19f : .27f;
      float low = smooth(layer==2 ? -5.f : 3.f,layer==2 ? -15.f : -8.f,el+crag*.42f);
      fog = mix(fog, .93f,low);
      // Drifting banks of spindrift clinging to the lee side of the peaks.
      float drift = fractal(az*.16f+phase,el*.73f,5);
      float bank = smooth(1.6f,0.f,std::abs(el + (layer==2 ? 10.f : 3.f) + 2*drift));
      fog = mix(fog, .95f, .55f*bank);
      float sunHalo = std::exp(-corona(az,el)*.085f);
      RGB air = mix(RGB{166,200,229}, mist, low);
      air = mix(air,{255,246,217}, sunHalo*.93f);
      c = mix(c,air,fog);
      c = c + RGB{78,48,16}*sunHalo;
      for(int k=lowest-1;k>=y;--k) film[k*W+i] = c;
      lowest = y;
    }
    skyline[i] = min(skyline[i], lowest);
  }
  if(layer==2)evergreens(density);
}

// One byte per column: 255 is 16 degrees up, 0 is 4 degrees down.
void writeSkyline(const char* name, int first, int step) {
  static const char digits[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::vector<uint32_t> bytes;
  for(int i=0;i<W/2;i+=step) {
    float y = 0;
    for(int k=0;k<step;k++) y += skyline[(first+i+k)%W]/float(step);
    bytes.push_back(std::lround(clamp((top-y/scale+4)/20)*255));
  }
  std::printf("export const %s =\n  '", name);
  for(size_t i=0;i<bytes.size();i+=3) {
    uint32_t v = bytes[i]<<16 | bytes[i+1]<<8 | bytes[i+2];
    for(int shift=18;shift>=0;shift-=6) std::putchar(digits[v>>shift&63]);
  }
  std::puts("';");
}

int main(int argc, char**) {
  for(int j=0;j<H;j++)for(int i=0;i<W;i++)film[j*W+i]=sky((i+.5f)/scale-180,top-(j+.5f)/scale);
  range(0);
  range(1);
  range(2);
  if (argc > 1) {
    std::puts("// Generated by HorizonBake.cpp. Do not edit.");
    writeSkyline("frontSkyline", W/4, 1);
    writeSkyline("backSkyline", W*3/4, 2);
    return 0;
  }
  std::printf("P6\n%d %d\n255\n",W,H);
  for(int j=0;j<H;j++)for(int i=0;i<W;i++){
    RGB c=film[j*W+(i+W/4)%W];
    float el = top-(j+.5f)/scale;
    c=mix(c,mist,smooth(-10,-21,el));
    for(float v:{c.r,c.g,c.b})std::putchar(int(std::clamp(v+.5f,0.f,255.f)));
  }
}
