Serves `../setup.sh` at https://setup.galaxymc.us (separate Worker "galaxysmp-setup", not the website).
Rebuild index.js from setup.sh and deploy:
  python3 -c "import json;s=open('../setup.sh').read();open('index.js','w').write('const SCRIPT = '+json.dumps(s)+';\nexport default { fetch() { return new Response(SCRIPT, { headers: { \'content-type\': \'text/x-shellscript; charset=utf-8\', \'cache-control\': \'no-store\' } }); } };\n')"
  CLOUDFLARE_API_TOKEN=proxy-injected CLOUDFLARE_ACCOUNT_ID=a464339742f7a2946723614c52cb9522 npx wrangler deploy
