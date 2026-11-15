// Adapt the existing proposal to Miro's documented native document dialect.
// GFM tables are rejected there: use nested native tables without dropping data.
// Run locally, then send the generated SVG through the configured Miro connector.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const root=resolve(import.meta.dirname,'../..');
const out=resolve(root,'generated-artifacts/jawn-brand-kit');
const read=name=>readFileSync(resolve(root,'docs/brand',name),'utf8');
const receipt=JSON.parse(readFileSync(resolve(out,'package-receipt.json'),'utf8'));
const delivery=JSON.parse(read('distribution-record.json'));
assert.equal(delivery.releaseId,receipt.releaseId,'Distribution record must identify this package.');
assert.equal(delivery.archive.sha256,receipt.archiveSha256);
const xml=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const fence=String.fromCharCode(96).repeat(3);
const groups=[
  {title:'Brand and interaction guidance',files:['README.md','guidelines.md','story.md','marketing.md']},
  {title:'Architecture and reusable assets',files:['architecture.md','assets.md','components.json','identity.json']},
  {title:'Research, earlier directions and governance',files:['history.md','civic-references.md','records.md','sources.json']},
];

function cells(line){
  const result=[];let value='';
  for(let i=1;i<line.length-1;i++){
    if(line[i]==='\\'&&line[i+1]==='|'){value+='|';i++;}
    else if(line[i]==='|'){result.push(value.trim());value='';}
    else value+=line[i];
  }
  result.push(value.trim());
  return result;
}
assert.deepEqual(cells('| A | B\\|C |'),['A','B|C']);
const counts={tables:0,rows:0,documents:3,files:12};
function nativeMarkdown(markdown,file){
  const lines=markdown.split('\n');let rendered='',inFence=false;
  for(let i=0;i<lines.length;i++){
    const line=lines[i];
    if(/^(`{3,}|~{3,})/.test(line))inFence=!inFence;
    if(!inFence&&/^\|.*\|$/.test(line)&&/^\|[\s:|-]+\|$/.test(lines[i+1]||'')){
      const headers=cells(line);
      assert.ok(headers.every(Boolean)&&new Set(headers).size===headers.length,`${file}: unique table headings required`);
      i++;const rows=[];
      while(/^\|.*\|$/.test(lines[i+1]||'')){
        const row=cells(lines[++i]);
        assert.equal(row.length,headers.length,`${file}: table column count mismatch`);
        rows.push(row);
      }
      counts.tables++;counts.rows+=rows.length;
      rendered+=`<foreignObject data-type="table" data-title="${xml(file+' / table '+counts.tables)}"><table><thead><tr>`;
      rendered+=headers.map(h=>`<th data-type="text">${xml(h)}</th>`).join('');
      rendered+='</tr></thead><tbody>';
      rendered+=rows.map(row=>'<tr>'+row.map(c=>`<td>${xml(c)}</td>`).join('')+'</tr>').join('');
      rendered+='</tbody></table></foreignObject>\n';
    }else{
      assert.ok(inFence||!/^!\[/.test(line),`${file}: place source images outside native documents`);
      rendered+=xml(line)+'\n';
    }
  }
  assert.equal(inFence,false,`${file}: unclosed code fence`);
  return rendered;
}
const header=title=>`# ${title}

Release ${receipt.releaseId}. Packaged ${receipt.createdAt}.
PROPOSED; NOT APPROVED; NOT APPLIED.

[Interactive proposal](${delivery.mirror.url}) · [Complete portable package](${delivery.archive.url}) · [Dated release manifest](${delivery.manifest.url})

This is native Miro guidance for the same proposal. Tables are native editable
Miro tables and JSON is shown in native code widgets. Formatting is adapted;
the complete original source remains in the linked, hash-indexed package.
Miro's viewer typography is not a new brand-font choice. Historical frames
are preserved. The package and these documents do not authorize rollout.

Package SHA-256: ${receipt.archiveSha256}

`;
const docs=groups.map((group,index)=>{
  let body=nativeMarkdown(header(group.title),'release header');
  for(const file of group.files){
    const source=read(file);
    body+=nativeMarkdown(`\n## ${file}\n\n`+(file.endsWith('.json')?fence+'json\n'+source+'\n'+fence:source),file);
  }
  const existingId=delivery.miro.nativeDocuments?.find(doc=>doc.title===group.title)?.fileId;
  const identity=existingId?` data-miro-id="${xml(existingId)}"`:` id="jawn-current-guidance-${index}"`;
  return {existing:Boolean(existingId),svg:`<foreignObject data-type="doc"${identity} x="${18000+index*1000}" y="1500" width="784" height="1105">\n${body}</foreignObject>`};
});
const wrap=body=>'<svg xmlns="http://www.w3.org/2000/svg">'+body+'</svg>';
// Re-running uses recorded IDs instead of generating duplicate review documents.
writeFileSync(resolve(out,'miro-native-update.svg'),wrap(docs.filter(d=>d.existing).map(d=>d.svg).join('')));
writeFileSync(resolve(out,'miro-native-create.svg'),wrap(docs.filter(d=>!d.existing).map(d=>d.svg).join('')));
writeFileSync(resolve(out,'miro-adaptation-check.json'),JSON.stringify({
  releaseId:receipt.releaseId,status:'passed',...counts,
  updateDocuments:docs.filter(d=>d.existing).length,createDocuments:docs.filter(d=>!d.existing).length,
  checks:['all 12 source files included','matching package identity','matching row widths','unique nonempty headings','balanced code fences','no silent image omission'],
},null,2)+'\n');
console.log(JSON.stringify(counts));
