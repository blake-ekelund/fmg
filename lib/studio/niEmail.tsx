import React from "react";
import { Body, Button, Column, Container, Font, Head, Heading, Hr, Html, Img, Link, Row, Section, Text } from "react-email";
import { EmailCopy } from "@/components/studio/EmailCopy";
import type { Design } from "./design";
import {niColors,niFont,niLogo,niSite,niStep,pairStart} from "./ni";

// NI's kit translated to Studio fields. One component serves the editable
// canvas and the actual message. Links only navigate in the delivered HTML.
export function NiSection({d,i,canvas=false}:{d:Design;i:number;canvas?:boolean}){
  const b=d.blocks[i], p=niColors(b.tone);
  const product=b.type==="spotlight", hero=b.type==="hero";
  const pair=product && b.treatment==="pair" && (pairStart(d.blocks,i)||pairStart(d.blocks,i-1));
  const heading=hero || b.type==="heading";
  const first=d.blocks.findIndex(v=>v.type==="hero");
  const main=i===(first<0?d.blocks.findIndex(v=>v.type==="heading"||v.type==="spotlight"):first);
  const url=!canvas && b.href ? new URL(b.href,niSite).href : undefined;
  const linked=(el:React.ReactNode)=>url && !canvas ? <Link href={url} style={{display:"block",color:p.ink,textDecoration:"none"}}>{el}</Link>:el;
  const photo= b.image ? linked(<Img src={b.image} width={pair?252:product?260:600} alt={b.alt}
    style={{display:"block",width:"100%",height:"auto",maxWidth:product?260:600,margin:"0 auto"}}/>) :
    canvas && product ? <Text style={{textAlign:"center",color:p.soft}}>Choose a product photo</Text> : null;
  const label=b.type==="button"?b.text:(hero||product)?b.label:"";
  const cta=label && (pair ? <Text style={{color:p.small,fontSize:14,fontWeight:600,margin:"12px 0 0"}}>{linked(<u>{label}</u>)}</Text> :
    <Button href={canvas?undefined:url} style={{background:p.accent,color:p.onAccent,fontFamily:niFont,borderRadius:0,
      fontSize:14,letterSpacing:1,fontWeight:700,padding:"15px 24px",lineHeight:"18px",textTransform:"uppercase",
      marginTop:b.type==="button"?0:20}}>{label}</Button>);
  const copy=<EmailCopy b={b}/>;
  const title=<Heading as={main?"h1":"h2"} style={{fontFamily:niFont,color:b.tone==="dark"?"#fff4cc":p.ink,
    fontSize:pair?16:main?32:product?22:20,lineHeight:pair?"22px":main?"38px":"28px",
    fontWeight:600,textTransform:pair?"none":"uppercase",letterSpacing:pair?0:main?2:1.5,margin:0}}>
    {b.text ? product?linked(copy):copy : canvas?"Your headline":""}
  </Heading>;
  const panel=<>
    {b.kicker && <Text style={{fontFamily:niFont,fontSize:pair?11:13,fontWeight:700,letterSpacing:1.4,color:p.small,lineHeight:"18px",margin:"0 0 9px",textTransform:"uppercase"}}>{b.kicker}</Text>}
    {title}
    {b.detail && <Text style={{fontFamily:niFont,fontSize:pair?15:17,lineHeight:pair?"22px":"27px",margin:pair?"6px 0 0":"13px 0 0",color:pair?p.soft:p.ink,whiteSpace:"pre-line"}}><EmailCopy b={b} field="detail"/></Text>}
    {cta}
  </>;
  const scent=b.treatment==="scent";
  const paragraph=<Text style={{fontFamily:niFont,margin:0,whiteSpace:"pre-line",color:scent?p.small:p.ink,fontStyle:b.treatment==="signoff"?"italic":"normal",
    fontWeight:scent?300:400,fontSize:scent?25:17,lineHeight:scent?"36px":"27px"}}>
    {b.text?copy:canvas?"Write your copy here":""}
  </Text>;
  const picture=<Column width="46%" style={{width:"46%",verticalAlign:"middle"}}>{photo}</Column>;
  const row=b.treatment==="step"||b.treatment==="ingredient";
  const padding=hero?"30px 32px":row?"9px 30px":scent?"30px 32px":b.type==="heading"?"26px 32px 8px":"15px 32px";
  return <Section data-studio-block={i} style={{fontFamily:niFont,color:p.ink,backgroundColor:p.bg,
    width:"100%",overflowWrap:"anywhere",textAlign:product?"left":b.align}}>
    {product ? pair ?
      <Section style={{padding:"20px 12px 24px"}}>{photo}<Section style={{paddingTop:14}}>{panel}</Section></Section> :
      <Section style={{padding:"18px 12px"}}><Row>
        {b.align!=="right" && picture}
        <Column width="54%" style={{padding:"12px 14px",verticalAlign:"middle",width:"54%"}}>{panel}</Column>
        {b.align==="right" && picture}
      </Row></Section>
    : b.type==="image" ? photo :
      <>{hero && photo}<Section style={{padding}}>
        {heading?panel:b.type==="button"?cta:b.type==="divider"?<Hr style={{borderColor:"#b2bfa4",margin:0}}/>:
        row ? <Row>
          <Column width={b.treatment==="step"?38:"38%"} style={{fontFamily:niFont,verticalAlign:"top",fontSize:b.treatment==="step"?26:16,lineHeight:"26px",color:p.small,paddingRight:12}}>
            {b.treatment==="step"?niStep(d.blocks,i):<strong>{b.kicker}</strong>}
          </Column><Column style={{verticalAlign:"top"}}>{b.treatment==="step"&&b.kicker&&<strong>{b.kicker}</strong>}{paragraph}</Column>
        </Row> : paragraph}
      </Section></>}
  </Section>;
}
export function NiMasthead({canvas=false}:{canvas?:boolean}){
  const logo=<Img src={niLogo} width="104" height="80" alt="Natural Inspirations" style={{margin:"0 auto",display:"block"}}/>;
  return <Section style={{backgroundColor:"#f7f7f7",padding:"16px 0",textAlign:"center"}}>{canvas?logo:<Link href={niSite}>{logo}</Link>}</Section>;
}
export function NiFooter({d,canvas=false}:{d:Design;canvas?:boolean}){
  const style={color:"#515151",textDecoration:"underline"};
  return <Section style={{borderTop:"1px solid #b2bfa4",padding:"26px 24px",backgroundColor:"#f7f7f7",textAlign:"center"}}>
    <Text style={{fontFamily:niFont,fontSize:13,lineHeight:"21px",color:"#515151",margin:0}}>
      Questions? Call 952-466-7417<br/>
      Fragrance Marketing Group, LLC<br/>7925 Stone Creek Dr #130, Chanhassen, MN 55317<br/>
      {d.audience==="wholesale"?"You’re receiving this as a Natural Inspirations retail partner.":"You’re receiving emails from Natural Inspirations."}{" "}
      {canvas?<u>Unsubscribe</u>:<Link href="{{unsubscribeUrl}}" style={style}>Unsubscribe</Link>}
    </Text>
  </Section>;
}
export function NiEmail({d}:{d:Design}){
  return <Html lang="en">
    <Head><Font fontFamily="Figtree" fallbackFontFamily={["Helvetica","Arial","sans-serif"]} webFont={{url:"https://cdn.jsdelivr.net/npm/@fontsource-variable/figtree@5/files/figtree-latin-wght-normal.woff2",format:"woff2"}} fontWeight="300 900"/></Head>
    <Body style={{margin:0,padding:0,fontFamily:niFont,backgroundColor:"#f7f7f7"}}>
      <Container style={{margin:"0 auto",maxWidth:600,width:"100%",backgroundColor:"#ffffff"}}>
        <NiMasthead/>
        {d.blocks.map((_,i)=>pairStart(d.blocks,i-1)?null:pairStart(d.blocks,i)?
          <Section key={i} style={{padding:"0 12px"}}><Row>
            {[i,i+1].map(n=><Column key={n} width="50%" style={{width:"50%",verticalAlign:"top",backgroundColor:niColors(d.blocks[n].tone).bg}}>
              <NiSection d={d} i={n}/>
            </Column>)}
          </Row></Section> : <NiSection d={d} i={i} key={i}/>)}
        <NiFooter d={d}/>
      </Container>
    </Body>
  </Html>;
}
