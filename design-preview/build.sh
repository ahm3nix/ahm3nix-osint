#!/usr/bin/env bash
# Inlines assets/ into preview.src.html -> dist/index.html (one self-contained page).
cd "$(dirname "$0")" && mkdir -p dist && python3 - <<'P'
import base64,re
s=open('preview.src.html').read()
s=re.sub(r'\{\{(\S+?)\}\}',lambda m:base64.b64encode(open('assets/'+m[1],'rb').read()).decode(),s)
open('dist/index.html','w').write(s);print(len(s)//1024,'KB')
P
