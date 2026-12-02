import random
import unittest
from model import Market, quote, leverage_limit, twap
S=10**9
P=10**18

class ProtocolTests(unittest.TestCase):
    def market(self):
        m=Market(); m.deposit_lp('lp',100*S); m.deposit_margin('alice',20*S); return m
    def test_cap(self):
        m=self.market(); p=m.open(1,'alice',S,100,P,1)
        self.assertEqual(quote(p,P*104//100).pnl,4*S)
        self.assertEqual(m.settle(1,P*120//100,'keeper',True).reason,'CAP'); self.assertEqual(m.reserved,0)
    def test_gap_loss(self):
        m=self.market(); m.open(1,'alice',S,100,P,1); q=m.settle(1,P*90//100,'keeper',True)
        self.assertEqual((q.pnl,q.payout,q.reward),(-S,0,0)); self.assertEqual(m.capital,101*S)
    def test_short(self):
        m=self.market(); p=m.open(1,'alice',S,100,P,-1)
        self.assertEqual(quote(p,P*96//100).pnl,4*S); self.assertEqual(quote(p,P*101//100).reason,'KO')
    def test_fee_moves_trigger(self):
        m=self.market(); p=m.open(1,'alice',S,100,P,1)
        self.assertEqual(quote(p,P*9921//10000).reason,'KO')
    def test_shares_locked(self):
        m=self.market(); m.open(1,'alice',S,10,P,1)
        with self.assertRaises(ValueError): m.withdraw_lp('lp',1)
        with self.assertRaises(ValueError): m.deposit_lp('bob',S)
        m.settle(1,P,'alice'); self.assertEqual(m.withdraw_lp('lp',100*S),100*S)
    def test_reservation_reject(self):
        m=self.market(); m.deposit_margin('alice',100*S)
        with self.assertRaises(ValueError): m.open(1,'alice',16*S,1,P,1)
        self.assertEqual(m.reserved,0); m.check()
    def test_unauthorized_and_duplicate(self):
        m=self.market(); m.open(1,'alice',S,10,P,1)
        with self.assertRaises(ValueError): m.settle(1,P,'mallory',True)
        m.settle(1,P,'alice')
        with self.assertRaises(ValueError): m.settle(1,P,'alice')
        with self.assertRaises(ValueError): m.open(1,'alice',S,10,P,1)
    def test_twap(self):
        self.assertEqual(twap([(0,100),(2,200),(8,100)],10,10,6),160)
        with self.assertRaises(ValueError): twap([(0,100),(8,200)],10,10,5)
        with self.assertRaises(ValueError): twap([(2,100)],10,10,10)
    def test_adaptive(self):
        self.assertEqual(leverage_limit(5000,2592000,20,2000,100),100)
        self.assertEqual(leverage_limit(5000,2592000,20,2000,10),10)
        self.assertLess(leverage_limit(250,2592000,20,2000,100),100)
        self.assertEqual(leverage_limit(5000,2592000,20,2000,100,False),0)
    def test_lp_share_proportional(self):
        m=self.market(); m.open(1,'alice',S,100,P,1); m.settle(1,P*90//100,'alice')
        shares=m.deposit_lp('bob',101*S); self.assertEqual(shares,100*S)
        self.assertEqual(m.withdraw_lp('bob',shares),101*S)
    def test_randomized_conservation(self):
        rng=random.Random(20261202); m=self.market(); m.deposit_lp('lp',900*S); m.deposit_margin('alice',1000*S)
        for i in range(1000):
            if m.positions and rng.random()<.55:
                id=rng.choice(list(m.positions)); price=P*rng.randrange(1,20001)//10000
                m.settle(id,price,'alice',maintenance=rng.randrange(0,10**8))
            else:
                try: m.open(i,'alice',rng.randrange(10**6,S),rng.randrange(1,101),P,rng.choice((-1,1)))
                except ValueError: pass
            m.check()
        for id in list(m.positions): m.settle(id,P,'alice')
        m.check(); self.assertEqual(m.oi,0)

if __name__=='__main__': unittest.main(verbosity=2)
