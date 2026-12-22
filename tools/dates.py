"""Extract each song's Date added to library from a Musicolet backup ZIP for a one-time phone import."""
import json, os, pathlib, sqlite3, subprocess, sys, tempfile, zipfile
from urllib.parse import parse_qs, urlsplit
# Musicolet encrypts backups with a fixed Blowfish key. Java reads its short key as is; OpenSSL pads it.
DECRYPT = '''import javax.crypto.*;import javax.crypto.spec.*;
class Decrypt{public static void main(String[] a)throws Exception{
var c=Cipher.getInstance("Blowfish");c.init(2,new SecretKeySpec("JSTMUSIC_2".getBytes(),"Blowfish"));
System.out.write(c.doFinal(System.in.readAllBytes()));System.out.flush();}}'''
java = os.path.join(os.environ['JAVA_HOME'],'bin','java') if os.environ.get('JAVA_HOME') else 'java'
dates = {}
skipped = 0
with tempfile.TemporaryDirectory() as tmp:
    tmp = pathlib.Path(tmp)
    (tmp/'Decrypt.java').write_text(DECRYPT)
    with zipfile.ZipFile(sys.argv[1]) as z:
        data = z.read('DB_SONGS_LOG')
    (tmp/'songs.db').write_bytes(subprocess.run([java,str(tmp/'Decrypt.java')],input=data,stdout=subprocess.PIPE,check=True).stdout)
    db = sqlite3.connect(tmp/'songs.db')
    for uri,added in db.execute('SELECT COL_PATH, COL_DATE_ADDED FROM TABLE_SONGS'):
        # musicolet://media-store?p_v=primary&p_rp=<folder>&p_dn=<file name>, dates in milliseconds
        q = {k:v[0] for k,v in parse_qs(urlsplit(uri).query.replace('+','%2B')).items()}
        if q.get('p_v')!='primary' or not added or added<1000:
            skipped += 1
            continue
        dates['/'.join(filter(None,[q.get('p_rp','').strip('/'),q['p_dn']]))] = added//1000
    db.close()
print(len(dates),'dates,',skipped,'skipped')
pathlib.Path(sys.argv[2]).write_text(json.dumps(dates,ensure_ascii=False),encoding='utf-8')
