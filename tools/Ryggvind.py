"""Ryggvind — original, 32 bars at 96 bpm. Run from project root.
Requires numpy, scipy and ffmpeg. Renders phase-aligned looping stems.
"""
import numpy as np
from scipy.signal import butter,sosfilt,fftconvolve
import subprocess
from pathlib import Path
R=32000
beat=.625
N=80*R
rng=np.random.default_rng(839)
bed,drums=[np.zeros((N,2)) for _ in range(2)]
def filt(x,f,kind='low',n=2):
 return sosfilt(butter(n,f,fs=R,btype=kind,output='sos'),x,axis=0)
def time(d):return np.arange(round(d*R))/R
def sine(cycles):return np.sin(cycles*2*np.pi)
def hz(note):return 440*2**((note-69)/12)
def put(bus,b,x,level,pan=0):
 k=round(b*beat*R)%N
 y=x[:,None]*level*np.sqrt([.5-pan*.5,.5+pan*.5])
 n=min(len(y),N-k)
 bus[k:k+n]+=y[:n]
 if n<len(y):bus[:len(y)-n]+=y[n:]
def noise(t):return rng.normal(size=t.shape)
def pluck(b,n,level,p,decay=1.2):
 t=time(4)
 f=hz(n)
 phase=f*t+.012*sine(t*4.3)*np.minimum(1,t*1.3)+.048*(1-np.exp(-50*t))
 x=sum(w*sine(phase*h*(1+.000038*h*h)+.016*sine(phase*2)*np.exp(-13*t))*np.exp(-t*(1+.25*h*h)/decay) for h,w in enumerate([0,1,.41,.23,.09,.22,.05,.08,.04]) if h)
 x+=.11*filt(noise(t),2900)*np.exp(-54*t)
 x*=np.minimum(1,t*215)*np.minimum(1,(4-t)*5)
 for delay,vol,pan in [(0,1,p),(.75,.28,-.72),(1.5,.14,.75),(2.25,.08,-p)]:
  put(bed,b+delay,x,level*vol,pan)
def pad(b,n,level):
 t=time(5.5)
 for side in [-1,1]:
  ph=hz(n)*(1+.0026*side)*t+.024*sine(t*.56+side*.1)+rng.random()
  x=sum(sine(k*ph)/k**1.7 for k in range(1,8))
  env=np.minimum(1,t/1.3)**1.7*np.exp(-np.maximum(t-2.4,0)**1.45*1.26)
  put(bed,b-.45,x*env,level,side*.78)
def bass(b,n,d,level):
 t=time(d*beat)
 ph=t*hz(n)+.034*(1-np.exp(-64*t))
 x=np.tanh(1.1*sine(ph)+.5*sine(ph*2+.05)*np.exp(-t*3)+.29*sine(ph*3)*np.exp(-t*6))
 put(drums,b,x*np.minimum(t*70,1)*np.exp(-.83*t)*np.minimum(1,(t[-1]-t)*19),level)
def percussion(b,key,v):
 t=time(1.6)
 a=noise(t)
 if key=='kick':
  x=sine(48*t+2.18*(1-np.exp(-44*t))+.27*(1-np.exp(-360*t)))*np.exp(-9*t)
  x+=.32*filt(a,2200)*np.exp(-260*t)
  put(drums,b,np.tanh(1.64*x),v)
 elif key=='snare':
  x=.73*sine(178*t+.43*(1-np.exp(-90*t)))*np.exp(-24*t)
  x+=filt(a,[520,9100],'band')*np.exp(-15*t)*.72
  for i in range(3):x+=np.roll(filt(noise(t),[980,3200],'band')*np.exp(-43*t),round((i*.009+.012)*R))
  put(drums,b,np.tanh(x*1.5),v,.11)
 elif key=='wash':
  put(drums,b,filt(a,7400,'high')*np.exp(-3.6*t),v,-.43)
 else:
  x=filt(a,[7150,13100],'band')+.13*sine(9372*t)*sine(5610*t)
  put(drums,b,x*np.exp(-(12 if key=='open' else 53)*t),v,rng.uniform(-.54,.54))
chords=[(35,[50,57,61,66]),(31,[50,54,59,66]),(38,[52,57,62,66]),(33,[52,57,61,66]),(35,[50,57,62,69]),(31,[50,55,59,66]),(38,[50,57,64,66]),(33,[52,57,61,64])]
motif=[[(0,78,1.2),(.77,76,.63),(1.5,73,.74),(3.5,69,.69)],[(.02,71,1),(2.5,74,.93),(3.28,76,.62)],[(0,78,1.14),(1.5,81,.66),(2.27,78,.83)],[(.5,76,.91),(2.75,73,.8),(3.51,69,.66)],[(0,71,1),(1.28,73,.64),(1.76,74,.91),(3,78,.77)],[(.5,76,.85),(1,74,.65),(2.5,71,.83)],[(0,69,1),(1.5,73,.73),(2.28,74,.79)],[(.5,76,.81),(1.5,73,.84)]]
for i in range(32):
 b=i*4
 part=i//8
 root,notes=chords[i%8]
 if part==2:root,notes=chords[(i+5)%8]
 for n in notes:pad(b,n,.086 if part!=2 else .096)
 pad(b,root+12,.094)
 for j,k in enumerate(([0,2,1,3,2,1,3,1] if part in [1,3] else [0,2,1,3])):
  pluck(b+j*(.5 if part in [1,3] else 1)+rng.uniform(0,.026), notes[k],.091 if j%2 else .125,(-1)**j*.46)
 if part!=2:
  for at,n,g in motif[i%8]:pluck(b+at,n,.177*g,.12,1.58)
 else:
  pluck(b+1.52,notes[2]+12,.15,-.15,2.4)
 if part==3:
  for j,k in enumerate([1,2,3]):pluck(b+1.52+j*.014,notes[k]+12,.07,.58,1.8)
 # Syncopated bass, displaced ghost snare and alternating sixteenth hats.
 for at,offset,d,vol in [(0,0,1.36,.44),(1.51,0,.44,.33),(2.25,7,.69,.33),(3,12,.42,.28),(3.54,7,.42,.21)]:
  if part==2 and at>1.6:continue
  bass(b+at,root+offset,d,vol)
 for at in ([0,2.5] if part==2 else [0,1.5,2.25,3.53] if i%2 else [0,.78,2.5]):
  percussion(b+at,'kick',.74 if at==0 else .57)
 for at in ([2.02] if part==2 else [1.02,3.02]):percussion(b+at,'snare',.43)
 if i%2:percussion(b+2.8,'snare',.125)
 if i%4==3:
  for j in range(3):percussion(b+3.27+j*.25,'snare',.125+j*.06)
 if i%8==0:percussion(b,'wash',.173)
 for j in range(8):
  percussion(b+j*.5+rng.uniform(0,.019),'open' if j==7 and i%2 else 'hat',(.093 if j%2 else .05)*rng.uniform(.84,1.12))
  if part in [1,3]:percussion(b+j*.5+.283,'hat',.032)
# Circular convolution carries the reverb through the loop point.
for bus,duration,wet in [(bed,4,.47),(drums,.61,.108)]:
 for ch in range(2):
  t=time(duration)
  ir=filt(noise(t),[310,6000],'band')*np.exp(-t*6/duration)*np.minimum(t*24,1)
  y=fftconvolve(bus[:,ch],ir/np.linalg.norm(ir))
  bus[:,ch]+=wet*y[:N]
  bus[:len(y)-N,ch]+=wet*y[N:]
 bus[:]=filt(bus,34,'high')
 bus[:]=np.tanh(bus*.97)
def encode(path,x,bitrate='144k'):
 subprocess.run(['ffmpeg','-v','error','-y','-ar',str(R),'-ac','2','-f','f32le','-i','-','-b:a',bitrate,'-metadata','title=Ryggvind','-metadata','artist=Lommehopp',path],input=x.astype('f').tobytes(),check=True)
Path('public/music').mkdir(exist_ok=True)
encode('public/music/egga.mp3',bed)
encode('public/music/puls.mp3',drums)
encode('../Ryggvind.mp3',np.tanh(.98*bed+.8*drums),'224k')
