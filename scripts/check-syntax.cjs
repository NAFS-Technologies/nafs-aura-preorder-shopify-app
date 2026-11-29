// Parse every JS/JSX/TS file with TypeScript. Does not claim Shopify runtime validation.
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const roots=['extensions','shared','tests','scripts'];
let files=0,errors=0;
function visit(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
 if(entry.name==='node_modules'||entry.name==='dist')continue;
 const file=path.join(dir,entry.name);
 if(entry.isDirectory()){visit(file);continue;}
 if(!/\.(?:jsx?|mjs|cjs|tsx?)$/.test(file))continue;
 const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
 files++;
 for(const d of source.parseDiagnostics){errors++;const loc=source.getLineAndCharacterOfPosition(d.start??0);console.error(file+':'+(loc.line+1)+':'+(loc.character+1)+' '+ts.flattenDiagnosticMessageText(d.messageText,'\n'));}
}}
for(const root of roots)if(fs.existsSync(root))visit(root);
console.log('Parsed '+files+' source files; '+errors+' syntax errors.');
if(errors)process.exitCode=1;
