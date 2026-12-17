import csv, json, collections
M={'OAK':'LV','WSH':'WAS','LA':'LAR','STL':'LAR','SD':'LAC'}
rec=collections.defaultdict(lambda:[0,0,0]); po=collections.defaultdict(set)
def add(season,a,b,sa,sb,playoff):
  a=M.get(a,a); b=M.get(b,b)
  if playoff: po[a].add(season); po[b].add(season); return
  for t,x,y in ((a,sa,sb),(b,sb,sa)):
    r=rec[(t,season)]; r[0 if x>y else 1 if x<y else 2]+=1
for r in csv.DictReader(open('/home/claude/fivethirtyeight/nfl-elo-game/data/nfl_games.csv')):
  s=int(r['season'])
  if 1966<=s<=1998: add(s,r['team1'],r['team2'],int(r['score1']),int(r['score2']),r['playoff']!='0')
for r in csv.DictReader(open('/home/claude/nflverse/nfldata/data/games.csv')):
  s=int(r['season'])
  if 1999<=s<=2025 and r['home_score']!='': add(s,r['away_team'],r['home_team'],int(r['away_score']),int(r['home_score']),r['game_type']!='REG')
teams=sorted({t for t,_ in rec})
out={t:{} for t in teams}
for (t,s),(w,l,ti) in rec.items(): out[t][s]=[w,l,ti]+([1] if s in po[t] else [])
json.dump(out,open('/tmp/hist.json','w'))
print(len(teams),teams)
det=out['DET']; print('DET seasons',len(det),'po',sorted(s for s,v in det.items() if len(v)>3))
for t in ['DET','KC','BAL','CLE','IND','HOU','TEN']:
  ys=sorted(out[t]); print(t,ys[0],ys[-1],len(ys))
print('2025 max', max(s for t in out for s in out[t]))
print('BAL 1970', out['BAL'].get(1970), 'IND 1970', out['IND'].get(1970))
