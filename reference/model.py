"""Executable economic reference, not an on-chain program. All money is lamports."""
from dataclasses import dataclass, field

BPS = 10_000
U64 = 2**64 - 1
U128 = 2**128 - 1

def require(ok, message):
    if not ok:
        raise ValueError(message)

def ceildiv(n, d):
    return (n + d - 1) // d

def money(n):
    require(isinstance(n, int) and 0 <= n <= U64, 'money out of bounds')
    return n

def muldiv(a, b, d, up=False):
    require(a >= 0 and b >= 0 and d > 0 and a*b <= U128, 'invalid mul-div')
    return ceildiv(a*b,d) if up else a*b//d

@dataclass(frozen=True)
class Position:
    owner: str
    margin: int
    leverage: int
    entry: int
    side: int
    reserve: int
    notional: int

@dataclass(frozen=True)
class Quote:
    pnl: int
    gross: int
    close_fee: int
    maintenance: int
    reward: int
    payout: int
    reason: str

def quote(p, price, maintenance=0, close_bps=6, ko_bps=8500, keeper=False):
    require(0 < price <= U128 and 0 < p.entry <= U128, 'bad price')
    require(0 <= close_bps <= BPS and 0 < ko_bps < BPS, 'bad fee/KO')
    require(maintenance >= 0, 'negative maintenance')
    change = (price-p.entry)*p.side
    raw = muldiv(p.notional,abs(change),p.entry,up=change<0)
    pnl = min(raw,p.reserve) if change >= 0 else -min(raw,p.margin)
    gross = money(p.margin+pnl)
    fee = min(gross,muldiv(p.notional,close_bps,BPS,True))
    maint = min(gross-fee,maintenance,p.margin//10)
    loss = max(0,-pnl)
    reason = 'KO' if loss+fee+maint >= muldiv(p.margin,ko_bps,BPS) else 'CAP' if pnl == p.reserve else 'VOLUNTARY'
    remaining = gross-fee-maint
    reward = min(remaining//10,10_000_000) if keeper and reason=='KO' else 0
    return Quote(pnl,gross,fee,maint,reward,remaining-reward,reason)

@dataclass
class Market:
    capital: int = 0
    total_shares: int = 0
    shares: dict = field(default_factory=dict)
    free: dict = field(default_factory=dict)
    positions: dict = field(default_factory=dict)
    used_ids: set = field(default_factory=set)
    fees: int = 0
    rewards: int = 0
    funded: int = 0
    utilization_bps: int = 6000
    open_bps: int = 6
    @property
    def reserved(self): return sum(p.reserve for p in self.positions.values())
    @property
    def oi(self): return sum(p.notional for p in self.positions.values())
    @property
    def locked(self): return sum(p.margin for p in self.positions.values())
    def check(self):
        assert 0 <= self.reserved <= self.capital
        assert self.total_shares == sum(self.shares.values())
        assert all(0<=x<=U64 for x in [self.capital,self.total_shares,self.fees,self.rewards,*self.free.values(),*self.shares.values()])
        assert self.capital+self.locked+sum(self.free.values())+self.fees+self.rewards == self.funded
        assert self.positions.keys() <= self.used_ids
    def deposit_lp(self, owner, amount):
        require(not self.positions and amount>0,'LP locked or invalid deposit')
        money(amount)
        require(not self.total_shares or self.capital>0,'recapitalization undefined')
        shares=amount if not self.total_shares else muldiv(amount,self.total_shares,self.capital)
        require(shares>0,'dust shares')
        cap=money(self.capital+amount); total=money(self.total_shares+shares); owned=money(self.shares.get(owner,0)+shares)
        self.capital=cap; self.total_shares=total; self.shares[owner]=owned; self.funded+=amount
        self.check(); return shares
    def withdraw_lp(self,owner,shares):
        require(not self.positions and 0<shares<=self.shares.get(owner,0),'LP locked or insufficient shares')
        amount=self.capital if shares==self.total_shares else muldiv(shares,self.capital,self.total_shares)
        self.capital-=amount; self.total_shares-=shares; self.shares[owner]-=shares; self.funded-=amount
        self.check(); return amount
    def deposit_margin(self,owner,amount):
        require(amount>0,'invalid deposit'); self.free[owner]=money(self.free.get(owner,0)+amount); self.funded+=amount; self.check()
    def withdraw_margin(self,owner,amount):
        require(0<amount<=self.free.get(owner,0),'insufficient free margin'); self.free[owner]-=amount; self.funded-=amount; self.check()
    def open(self,id,owner,margin,leverage,entry,side,max_leverage=100,cap=4):
        require(id not in self.used_ids,'duplicate position'); require(1<=leverage<=min(max_leverage,100) and side in (-1,1),'risk/side')
        require(margin>=10000 and 0<entry<=U128 and 1<=cap<=4,'invalid position')
        n=money(margin*leverage); r=money(margin*cap); fee=muldiv(n,self.open_bps,BPS,True)
        require(self.reserved+r<=muldiv(self.capital,self.utilization_bps,BPS),'reserve capacity')
        require(self.free.get(owner,0)>=margin+fee,'insufficient margin')
        require(self.oi+n<=2*self.capital,'OI capacity')
        fees=money(self.fees+fee)
        p=Position(owner,margin,leverage,entry,side,r,n)
        self.free[owner]-=margin+fee; self.fees=fees; self.positions[id]=p; self.used_ids.add(id); self.check(); return p
    def settle(self,id,price,actor,keeper=False,maintenance=0):
        require(id in self.positions,'position not open'); p=self.positions[id]
        q=quote(p,price,maintenance,keeper=keeper)
        require((actor==p.owner and not keeper) or (keeper and q.reason!='VOLUNTARY'),'unauthorized settlement')
        capital=money(self.capital-q.pnl+q.maintenance)
        free=money(self.free[p.owner]+q.payout); fees=money(self.fees+q.close_fee); rewards=money(self.rewards+q.reward)
        self.capital=capital; self.free[p.owner]=free; self.fees=fees; self.rewards=rewards; del self.positions[id]
        self.check(); return q

# Demonstration thresholds, not calibrated production limits.
TIERS=((5,10,3600,500,3000),(10,50,21600,300,4000),(25,250,86400,150,5000),(50,1000,604800,75,5500),(100,5000,2592000,25,6000))
def leverage_limit(depth_sol,age_s,vol_bps,util_bps,source_cap,healthy=True):
    if not healthy or min(depth_sol,age_s,vol_bps,util_bps,source_cap)<0: return 0
    return max((l for l,d,a,v,u in TIERS if depth_sol>=d and age_s>=a and vol_bps<=v and util_bps<=u and l<=source_cap),default=0)

def twap(observations, end, window, max_gap):
    """Piecewise constant mark; no extrapolation across oversized gaps."""
    require(window>0 and max_gap>0 and len(observations)>0,'invalid window')
    require(all(p>0 for _,p in observations),'invalid price')
    require(all(t1<t2 for (t1,_),(t2,_) in zip(observations,observations[1:])),'nonmonotonic timestamps')
    start=end-window
    require(observations[0][0]<=start and observations[-1][0]<=end,'insufficient coverage')
    weighted=0; covered=0
    for i,(t,p) in enumerate(observations):
        nxt=observations[i+1][0] if i+1<len(observations) else end
        duration=max(0,min(nxt,end)-max(t,start))
        if duration:
            require(nxt-t<=max_gap,'observation gap')
            weighted+=p*duration; covered+=duration
    require(covered==window,'incomplete window')
    return weighted//window
