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
      const title=file+' / table '+counts.tables;
      const existingTable=delivery.miro.nativeTables?.find(table=>table.title===title);
      if(delivery.miro.nativeDocuments?.length&&!existingTable)throw new Error(`No stable Miro table ID recorded for ${title}; refusing to create a duplicate.`);
      const identity=existingTable?` data-miro-id="${xml(existingTable.fileId)}"`:'';
      if(existingTable){
        assert.equal(existingTable.fieldIds?.length,headers.length,`${title}: stored field IDs do not match the source columns.`);
        assert.equal(existingTable.rowIds?.length,rows.length,`${title}: stored row IDs do not match the source rows.`);
      }
      rendered+=`<foreignObject data-type="table"${identity} data-title="${xml(title)}"><table><thead><tr>`;
      rendered+=headers.map((h,index)=>`<th data-type="text" data-field-id="${xml(existingTable?.fieldIds[index]??'')}"${index===0?' data-role="title"':''}>${xml(h)}</th>`).join('');
      rendered+='</tr></thead><tbody>';
      rendered+=rows.map((row,index)=>`<tr${existingTable?` data-record-id="${xml(existingTable.rowIds[index])}"`:''}>`+row.map(c=>`<td>${xml(c)}</td>`).join('')+'</tr>').join('');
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
  const existingDocument=delivery.miro.nativeDocuments?.find(doc=>doc.title===group.title);
  const existingId=existingDocument?.fileId;
  const identity=existingId?` data-miro-id="${xml(existingId)}"`:` id="jawn-current-guidance-${index}"`;
  // Miro measures native document height from rendered contents; the authored
  // height is only a seed. Store observed bounds and verify sibling documents
  // do not overlap instead of repeatedly forcing a height.
  return {existing:Boolean(existingId),svg:`<foreignObject data-type="doc"${identity} x="${18000+index*1000}" y="1500" width="784" height="1105">\n${body}</foreignObject>`};
});
const wrap=body=>'<svg xmlns="http://www.w3.org/2000/svg">'+body+'</svg>';
const frameTitle=`JAWN current review ${receipt.releaseId}`;
const frame=`<g id="m3458764690481403306" data-miro-id="3458764690481403306" transform="translate(18000,0)" data-frame="${xml(frameTitle)}">
<rect data-type="frame" x="0" y="0" width="2800" height="1200" fill="#ffffff" data-title="${xml(frameTitle)}" />
<textArea id="m3458764690481403314" data-miro-id="3458764690481403314" x="64" y="72" width="709" height="68" fill="#1b1b1b" font-family="noto_sans" font-size="48" text-align="left">JAWN · Brand Identity Kit</textArea>
<textArea id="m3458764690481403315" data-miro-id="3458764690481403315" x="64" y="172" width="1200" height="40" fill="#1b1b1b" font-family="noto_sans" font-size="28" text-align="left">${xml(`${receipt.releaseId} · ${receipt.createdAt}`)}</textArea>
<textArea id="m3458764690481403317" data-miro-id="3458764690481403317" x="64" y="217" width="1063" height="79" fill="#1b1b1b" font-family="noto_sans" font-size="28" text-align="left">PROPOSED · Not approved · Not applied · Earlier designs preserved</textArea>
<rect id="m3458764690481403318" data-miro-id="3458764690481403318" x="64" y="360" width="830" height="32" fill="#005ea2" data-text-color="#1a1a1a" data-font-family="open_sans" data-font-size="14" data-text-align="left" data-text-align-vertical="top" stroke="none" />
<textArea id="m3458764690481403319" data-miro-id="3458764690481403319" x="64" y="424" width="337" height="84" fill="#1b1b1b" font-family="noto_sans" font-size="30" text-align="left">USWDS 3 Reference</textArea>
<textArea id="m3458764690481403320" data-miro-id="3458764690481403320" x="64" y="512" width="125" height="40" fill="#1b1b1b" font-family="noto_sans" font-size="28" text-align="left">#005ea2</textArea>
<rect id="m3458764690481403321" data-miro-id="3458764690481403321" x="964" y="360" width="830" height="32" fill="#0f6460" data-text-color="#1a1a1a" data-font-family="open_sans" data-font-size="14" data-text-align="left" data-text-align-vertical="top" stroke="none" />
<textArea id="m3458764690481403322" data-miro-id="3458764690481403322" x="964" y="445" width="509" height="42" fill="#1b1b1b" font-family="noto_sans" font-size="30" text-align="left">JAWN Common (recommended)</textArea>
<textArea id="m3458764690481403323" data-miro-id="3458764690481403323" x="964" y="512" width="126" height="40" fill="#1b1b1b" font-family="noto_sans" font-size="28" text-align="left">#0f6460</textArea>
<rect id="m3458764690481403324" data-miro-id="3458764690481403324" x="1864" y="360" width="830" height="32" fill="#1a3666" data-text-color="#1a1a1a" data-font-family="open_sans" data-font-size="14" data-text-align="left" data-text-align-vertical="top" stroke="none" />
<textArea id="m3458764690481403325" data-miro-id="3458764690481403325" x="1864" y="445" width="344" height="42" fill="#1b1b1b" font-family="noto_sans" font-size="30" text-align="left">Civic Infrastructure</textArea>
<textArea id="m3458764690481403326" data-miro-id="3458764690481403326" x="1864" y="512" width="126" height="40" fill="#1b1b1b" font-family="noto_sans" font-size="28" text-align="left">#1a3666</textArea>
<textArea id="m3458764690481403327" data-miro-id="3458764690481403327" x="64" y="772" width="2600" height="236" fill="#1b1b1b" font-family="noto_sans" font-size="28" text-align="left">All three support JAWN-family, co-branded and fully white-label presentation.<br/>Neighbor, Operator, 12 historical Miro systems and three earlier logo concepts remain available.<br/>New quality gates separate the design proposal from a future application release.<br/><a href="${delivery.mirror.url}">Open interactive current proposal</a><br/><a href="${delivery.archive.url}">Download complete current package</a><br/><a href="${delivery.manifest.url}">Read dated release manifest</a></textArea>
</g>`;
// Re-running uses recorded IDs instead of generating duplicate review documents.
writeFileSync(resolve(out,'miro-native-update.svg'),wrap(frame+docs.filter(d=>d.existing).map(d=>d.svg).join('')));
writeFileSync(resolve(out,'miro-native-create.svg'),wrap(docs.filter(d=>!d.existing).map(d=>d.svg).join('')));
writeFileSync(resolve(out,'miro-adaptation-check.json'),JSON.stringify({
  releaseId:receipt.releaseId,status:'passed',...counts,
  updateDocuments:docs.filter(d=>d.existing).length,createDocuments:docs.filter(d=>!d.existing).length,
  checks:['all 12 source files included','matching package identity','matching row widths','unique nonempty headings','balanced code fences','no silent image omission'],
},null,2)+'\n');
console.log(JSON.stringify(counts));
