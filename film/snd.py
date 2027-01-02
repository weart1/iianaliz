import json,os,numpy as np,wave
SR=48000;D=os.path.dirname(os.path.abspath(__file__))+'/';J=json.load(open(D+'ev.json'));N=int(J['DUR']*SR);X=N+SR*5;rng=np.random.default_rng(7)
dry=np.zeros((2,X));wet=np.zeros((2,X));T=lambda d:np.arange(int(d*SR))/SR
def add(s,t,g=1,pan=0,w=.25):
    i=int(t*SR);l=np.cos((pan+1)*np.pi/4)*1.414;r=np.sin((pan+1)*np.pi/4)*1.414
    s=np.atleast_2d(s);a=s[0];b=s[-1];n=min(len(a),X-i)
    for k,(c,q) in enumerate(((a,l),(b,r))): dry[k,i:i+n]+=c[:n]*g*q;wet[k,i:i+n]+=c[:n]*g*q*w
def band(n,lo,hi):
    f=np.fft.rfftfreq(n,1/SR);S=np.fft.rfft(rng.standard_normal(n))*np.exp(-np.log2(np.maximum(f,1)/np.sqrt(lo*hi))**2/(2*(np.log2(hi/lo)/2)**2));y=np.fft.irfft(S,n);return y/np.abs(y).max()
def sweep(d,f0,f1,peak=.5,width=1.3):
    n=int(d*SR);y=np.zeros((2,n));M=14;x=np.linspace(0,1,n)
    for k in range(M):
        c=k/(M-1);f=f0*(f1/f0)**c;e=np.exp(-((x-(.12+c*.76))/.13)**2)
        for ch in(0,1): y[ch]+=band(n,f/width,f*width)*e
    return y/np.abs(y).max()*np.sin(np.pi*x**(np.log(.5)/np.log(peak)))**1.6
def bell(f,d=1.2,br=.35,a=.003):
    t=T(d);e=np.minimum(t/a,1);return e*(np.sin(2*np.pi*f*t)*np.exp(-t*4.2/d)+br*np.sin(2*np.pi*f*2.756*t)*np.exp(-t*11/d)+br*.45*np.sin(2*np.pi*f*5.4*t)*np.exp(-t*22/d))
def mar(f,d=.5): t=T(d);return np.minimum(t/.002,1)*(np.sin(2*np.pi*f*t)*np.exp(-t*11)+.28*np.sin(2*np.pi*f*3.93*t)*np.exp(-t*38))
def key(v):
    t=T(.07);p=rng.uniform(.88,1.14);return v*(band(len(t),1700*p,4600*p)*np.exp(-t*190)*.75+np.sin(2*np.pi*185*p*t)*np.exp(-t*85)*.55)
def click():
    t=T(.12);y=band(len(t),1500,5200)*np.exp(-t*260)+np.sin(2*np.pi*(150+160*np.exp(-t*90))*t)*np.exp(-t*48)*.9;u=np.zeros(len(t));k=int(.055*SR);u[k:]=(band(len(t),2400,6500)*np.exp(-t*330))[:-k]*.5;return y+u
def pop(): t=T(.16);return np.sin(2*np.pi*np.cumsum(360+520*(1-np.exp(-t*45)))/SR)*np.exp(-t*30)*np.minimum(t/.002,1)
SC=[587.33,659.26,739.99,880,987.77,1174.66,1318.5,1479.98];nt=0;ba=0
for t,n,v,p in J['EV']:
    if n=='key': add(key(v),t,.17,p,.12)
    elif n=='click': add(click(),t,.42,.15,.18)
    elif n=='pop': add(pop(),t,.24*v,p,.3)
    elif n=='air': add(sweep(1.1,500,2600,.3),t-.08,.06,0,.5)
    elif n=='whoosh': add(sweep(1.15,160,3000,.5),t-.18,.2*v,0,.4)
    elif n=='tick': add(mar(SC[nt%8]*(1 if nt<11 else 2)/1),t,.15*v,p,.4);nt+=1
    elif n=='miss': add(mar(220,.5)+.8*mar(207.65,.5),t,.24*v,p,.35)
    elif n=='scan':
        d=3.2;x=T(d);e=np.sin(np.pi*x/d)**1.2;s=sweep(d,350,5200,.6)*.5;tone=sum(np.sin(2*np.pi*f*x*(1+.0015*i)+i)*(.6+.4*np.sin(2*np.pi*(5+i)*x)) for i,f in enumerate((293.66,440,587.33)))*.16*e;add(s+tone,t,.2,0,.6)
    elif n=='pin': add(bell([659.26,739.99,493.88][ba%3],1,.25)+.5*np.pad(pop(),(0,SR-len(pop()))),t,.19,p,.5);ba+=1
    elif n=='shine':
        for i,f in enumerate((587.33,880,1174.66,1479.98,1760)): add(bell(f,1.5,.2),t+i*.065,.12*v,-.4+i*.2,.8)
    elif n=='done': [add(bell(f,1.1,.18),t+i*.09,.17*v,0,.55) for i,f in enumerate((880,1318.5))]
    elif n=='bar': add(mar([880,739.99,587.33,440][int(round((t-27.7)/.17))]/1),t,.24,p,.4)
    elif n=='chord':
        for i,f in enumerate((146.83,220,369.99,554.37,659.26)): add(bell(f,3.2,.12,.02),t+i*.03,.12*v,-.5+i*.25,.9)
sfx=dry.copy();swet=wet.copy();dry[:]=0;wet[:]=0
# подложка: 20 тактов и хвост по 2,25 с, тёплые аккорды и мягкий пульс
bar=2.25;CH=[(146.83,220,277.18,329.63,369.99),(123.47,185,220,277.18,329.63),(98,196,246.94,293.66,369.99),(110,220,246.94,329.63,369.99)]
def pad(f,d):
    t=T(d);y=np.zeros((2,len(t)))
    for c in(0,1):
        for dt in(-.0035,.0012,.004):
            ff=f*(1+dt*(1 if c else -1));ph=rng.uniform(0,6.28)
            for h in range(1,7): y[c]+=np.sin(2*np.pi*ff*h*t+ph*h)/h**2.1
    return y*np.minimum(t/.9,1)**1.5*np.minimum((d-t)/1.3,1).clip(0)**1.5
for b in range(10):
    for i,f in enumerate(CH[b%4]): add(pad(f,bar*2+1.3),b*bar*2,.0085*(1.5 if i==0 else 1),0,.5)
for s in range(int(47.5/(bar/8))):
    t=s*bar/8;B=int(t/(bar*2))%4;act=np.interp(t,[0,3,12.5,13,44.8,45.5],[.35,.6,.7,1,1,.25]);f=CH[B][[1,3,4,2,3,1,4,2][s%8]]*2;add(bell(f,.9,.08,.006),t,.03*act*(1.25 if s%4==0 else .85),.45*np.sin(s*1.7),.7)
for b in range(int(47.5/(bar/4))):
    t=b*bar/4
    if 12.9<t<44.8:
        x=T(.28);add(np.sin(2*np.pi*(47*x+1.6*(1-np.exp(-x*38))))*np.exp(-x*13)*np.minimum(x/.003,1),t,.1 if b%2==0 else .05,0,.05)
        add(band(2400,7000,13000)*np.exp(-T(.05)*120),t+bar/8,.016,.2,.2)
# реверберация
L=int(2.4*SR);x=np.arange(L)/SR;y=np.zeros((2,X))
for c in(0,1):
    ir=rng.standard_normal(L)*np.exp(-x*2.9);F=np.fft.rfft(ir);f=np.fft.rfftfreq(L,1/SR);ir=np.fft.irfft(F/(1+(f/4200)**2)*(f/(f+180)),L);ir[:int(.012*SR)]*=.2;ir/=np.sqrt((ir**2).sum());n=X+L
    y[c]=np.fft.irfft(np.fft.rfft(wet[c]*1.0+swet[c],n)*np.fft.rfft(ir,n),n)[:X]
mus=dry
r=lambda a:20*np.log10(np.sqrt((a**2).mean())+1e-9)
print('sfx rms',r(sfx[:,:N]),'music rms',r(mus[:,:N]))
mix=sfx*1.0+mus+y*.55
out=mix[:,:N].copy();out[:,:X-N]+=mix[:,N:]
out-=out.mean(1,keepdims=True);out=np.tanh(out/np.abs(out).max()*1.5);out*=.84/np.abs(out).max()
w=wave.open(D+'snd.wav','wb');w.setnchannels(2);w.setsampwidth(2);w.setframerate(SR);w.writeframes((out.T*32767).astype('<i2').tobytes());w.close()
