// Small offline OOXML writer. Use inline strings so names and labels never become formulas.
const encoder=new TextEncoder();
const decl='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg='http://schemas.openxmlformats.org/package/2006/relationships';
const type='application/vnd.openxmlformats-officedocument.spreadsheetml';
const xml=value=>String(value??'').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function header(...values){
 const a=new Uint8Array(values.reduce((n,[bytes])=>n+bytes,0)),v=new DataView(a.buffer);
 let p=0;
 for(const [bytes,x] of values){if(bytes===4)v.setUint32(p,x,true);else v.setUint16(p,x,true);p+=bytes;}
 return a;
}
function crc32(data){
 let n=-1;
 for(const byte of data){n^=byte;for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);}
 return (n^-1)>>>0;
}
function zip(files){
 const body=[],directory=[];
 let offset=0,length=0,count=0;
 for(const [path,source] of Object.entries(files)){
  const name=encoder.encode(path),data=encoder.encode(decl+source);
  const meta=[[2,20],[2,0],[2,0],[2,0],[2,33],[4,crc32(data)],[4,data.length],[4,data.length],[2,name.length],[2,0]];
  const local=header([4,0x04034b50],...meta);
  const record=header([4,0x02014b50],[2,20],...meta,[2,0],[2,0],[2,0],[4,0],[4,offset]);
  body.push(local,name,data);directory.push(record,name);
  length+=record.length+name.length;offset+=local.length+name.length+data.length;count++;
 }
 const end=header([4,0x06054b50],[2,0],[2,0],[2,count],[2,count],[4,length],[4,offset],[2,0]);
 return new Blob([...body,...directory,end],{type:type+'.sheet'});
}
function sheet(rows){
 const columns=rows[0].map((_,i)=>{
  const width=rows.reduce((n,row)=>Math.min(42,Math.max(n,String(row[i]??'').length+4)),13);
  return '<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+width+'" customWidth="1"/>';
 });
 const cells=rows.map((row,i)=>'<row r="'+(i+1)+'" ht="'+(i?20:28)+'" customHeight="1">'+row.map((value,j)=>{
  const ref=String.fromCharCode(65+j)+(i+1);
  if(Number.isFinite(value))return '<c r="'+ref+'"><v>'+value+'</v></c>';
  return '<c r="'+ref+'" s="'+(i?0:1)+'" t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>';
 }).join('')+'</row>');
 return '<worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+columns.join('')+'</cols><sheetData>'+cells.join('')+'</sheetData><autoFilter ref="A1:'+String.fromCharCode(64+columns.length)+rows.length+'"/></worksheet>';
}
export function workbook(sheets){
 const names=Object.keys(sheets),files={};
 const each=fn=>names.map((n,i)=>fn(n,i+1)).join('');
 files['[Content_Types].xml']='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+type+'.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="'+type+'.styles+xml"/>'+each((_,i)=>'<Override PartName="/xl/worksheets/sheet'+i+'.xml" ContentType="'+type+'.worksheet+xml"/>')+'</Types>';
 files['_rels/.rels']='<Relationships xmlns="'+pkg+'"><Relationship Id="r1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>';
 files['xl/workbook.xml']='<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets>'+each((n,i)=>'<sheet name="'+xml(n)+'" sheetId="'+i+'" r:id="r'+i+'"/>')+'</sheets></workbook>';
 files['xl/_rels/workbook.xml.rels']='<Relationships xmlns="'+pkg+'"><Relationship Id="styles" Type="'+rel+'/styles" Target="styles.xml"/>'+each((_,i)=>'<Relationship Id="r'+i+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+i+'.xml"/>')+'</Relationships>';
 files['xl/styles.xml']='<styleSheet xmlns="'+ns+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF332455"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
 names.forEach((n,i)=>files['xl/worksheets/sheet'+(i+1)+'.xml']=sheet(sheets[n]));
 return zip(files);
}
