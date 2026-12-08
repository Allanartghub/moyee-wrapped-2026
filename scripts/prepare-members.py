"""Run locally, never upload outputs to GitHub. Python 3.9+."""
import argparse, csv, json, secrets, hmac, hashlib, base64, re, os
from pathlib import Path
from datetime import datetime, timezone
ADMIN='allan@moyeecoffee.com'
FIELDS=['name','orders','explicit_total_grams','explicit_total_bags','distinct_standalone_coffees','distinct_standalone_microlots','draft_personality','standalone_product_breakdown','home_machine_breakdown']
def mac(secret,text):
    return base64.urlsafe_b64encode(hmac.new(secret.encode(),text.encode(),hashlib.sha256).digest()).decode().rstrip('=')
def put(path,text):
    with open(path,'x',encoding='utf-8',newline='') as f: f.write(text)
def main():
    p=argparse.ArgumentParser();p.add_argument('csv');p.add_argument('output');p.add_argument('--testers',help='Private text file with ICC email addresses, one per line');p.add_argument('--expiry',default='2027-02-01T00:00:00+00:00');a=p.parse_args()
    root=Path(__file__).resolve().parents[1]; out=Path(a.output).resolve()
    if out==root or root in out.parents: p.error('Output must be outside the project directory.')
    if out.exists(): p.error('Output already exists; refusing to overwrite campaign codes.')
    expiry=int(datetime.fromisoformat(a.expiry).timestamp()); assert expiry>datetime.now(timezone.utc).timestamp(),'Expiry must be in the future'
    with open(a.csv,encoding='utf-8-sig',newline='') as f:
        reader=csv.DictReader(f); assert set(FIELDS+['email']).issubset(reader.fieldnames or []),'Missing CSV fields'; rows=list(reader)
    emails=set(); testers=set(Path(a.testers).read_text(encoding='utf-8-sig').lower().split()) if a.testers else set()
    for r in rows:
        email=r['email'].strip().lower(); assert re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',email) and email!=ADMIN and email not in emails,'Invalid, duplicate or administrator email'; emails.add(email)
        for k in ['standalone_product_breakdown','home_machine_breakdown']:
            assert isinstance(json.loads(r[k] or '{}'),dict),'Invalid product JSON'
    if testers-emails: p.error(f'{len(testers-emails)} tester email(s) not found in ICC CSV. Check the private tester list.')
    os.umask(0o077); out.mkdir(parents=True,mode=0o700)
    pepper=secrets.token_urlsafe(32); session=secrets.token_urlsafe(32); admin=secrets.token_urlsafe(16); index=[]; bulk=[]; campaign=[]
    for r in rows:
        email=r['email'].strip().lower(); code=secrets.token_urlsafe(16); mid=mac(pepper,'email:'+email); member={k:r[k] for k in FIELDS}; first=r['name'].strip().split(); member['name']=first[0] if first else ''; member['id']=mid; index.append({'id':mid,'name':r['name'],'email':email}); rec={'member':member,'verifier':mac(pepper,'code:'+email+'\n'+code),'version':secrets.token_urlsafe(16),'enabled':True,'tester':email in testers,'expiry':expiry};bulk.append({'key':'member:'+mid,'value':json.dumps(rec,ensure_ascii=False,separators=(',',':'))});campaign.append({'email':email,'first_name':member['name'],'wrapped_code':code,'internal_tester':'yes' if email in testers else 'no'})
    bulk.append({'key':'admin:index','value':json.dumps(index,ensure_ascii=False,separators=(',',':'))})
    put(out/'icc_kv_import.json',json.dumps(bulk,ensure_ascii=False));put(out/'cloudflare_secrets.json',json.dumps({'CODE_PEPPER':pepper,'SESSION_SECRET':session,'ADMIN_CREDENTIAL_HASH':mac(pepper,'code:'+ADMIN+'\n'+admin),'CAMPAIGN_EXPIRY':str(expiry)}));put(out/'admin_code.txt',ADMIN+'\n'+admin+'\n')
    with open(out/'icc_campaign.csv','x',encoding='utf-8',newline='') as f:
        writer=csv.DictWriter(f,fieldnames=['email','first_name','wrapped_code','internal_tester']);writer.writeheader();writer.writerows(campaign)
    print(f'Prepared {len(rows)} real records, {len(testers)} internal testers and one separate admin credential. Keep all output files private.')
if __name__=='__main__': main()
