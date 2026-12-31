import React from "react";
import { Body, Button, Column, Container, Font, Head, Heading, Hr, Html, Img, Link, Row, Section, Text } from "react-email";
import {emailLogoFor} from "@/lib/email/brandLogo";
import { EmailCopy } from "@/components/studio/EmailCopy";
import type {Design} from "./design";
import {pairStart} from "./ni";
import {sassyFont,sassySite} from "./sassy";

const pop="#ff3e86",ink="#1a1a1a",deep="#b3295c",tint="#fde9f1";
export function SassySection({d,i,canvas=false}:{d:Design;i:number;canvas?:boolean}){
  const b=d.blocks[i];
  const hero=b.type==="hero", product=b.type==="spotlight", chat=b.treatment==="chat", pick=b.treatment==="pick";
  const pair=product && (pairStart(d.blocks,i)||pairStart(d.blocks,i-1));
  const bg=hero?pop:chat||b.tone==="tint"?tint:"#fff";
  const href=!canvas && b.href?new URL(b.href,sassySite).href:undefined;
  const linked=(v:React.ReactNode)=>href?<Link href={href} style={{display:"block",color:ink,textDecoration:"none"}}>{v}</Link>:v;
  const label=b.type==="button"?b.text:product||hero?b.label:"";
  const photo=b.image?linked(<Img src={b.image} width={product?250:600} alt={b.alt} style={{width:"100%",display:"block",margin:"auto",height:"auto",maxWidth:product?250:600}}/>):null;
  const cta=label && <Button href={href} style={{backgroundColor:hero?ink:pick?tint:pop,color:hero?"#fff":ink,fontWeight:800,fontFamily:sassyFont,
    borderRadius:pick?14:40,padding:pair?"10px 14px":"14px 22px",fontSize:pair?14:16,lineHeight:"20px",marginTop:b.type==="button"?0:15}}>
    {label}{pick?"  →":""}
  </Button>;
  const copy=<EmailCopy b={b}/>;
  const panel=<>
    {b.kicker && <Text style={{margin:"0 0 5px",color:hero?ink:deep,fontFamily:sassyFont,fontSize:13,fontWeight:800,letterSpacing:1}}>{b.kicker}</Text>}
    <Heading as={hero?"h1":"h2"} style={{fontFamily:sassyFont,color:ink,fontSize:hero?43:pair?18:25,lineHeight:hero?"44px":pair?"21px":"26px",
      fontWeight:900,textTransform:"uppercase",letterSpacing:hero?-1.8:-.6,margin:0,overflowWrap:"anywhere"}}>{b.text?copy:hero?"Your shout":"Headline"}</Heading>
    {b.detail && <Text style={{fontFamily:sassyFont,fontSize:pair?15:17,lineHeight:pair?"21px":"25px",margin:"12px 0 0",whiteSpace:"pre-line",color:ink}}><EmailCopy b={b} field="detail"/></Text>}
    {cta}
  </>;
  const body=<Text style={{margin:0,fontFamily:sassyFont,fontSize:17,lineHeight:"25px",color:ink,whiteSpace:"pre-line"}}>
    {b.kicker&&<><strong style={{color:deep}}>{b.kicker}</strong><br/></>}{b.text?copy:canvas?"Your copy":""}
  </Text>;
  const picture=<Column width="44%" style={{width:"44%"}}>{photo}</Column>;
  return <Section data-studio-block={i} style={{backgroundColor:bg,fontFamily:sassyFont,textAlign:product?"left":b.align,color:ink,width:"100%"}}>
    {product && !pair ? <Row>{b.align!=="right"&&picture}<Column style={{padding:14,width:"56%"}}>{panel}</Column>{b.align==="right"&&picture}</Row>:
      b.type==="image"?photo:<>{hero && photo}
      <Section style={{padding:pair?"18px 12px":chat||pick?"7px 24px":hero?"25px 26px 30px":"16px 25px"}}>
        {product && photo}
        {product || hero || b.type==="heading"?panel:b.type==="divider"?<Hr style={{borderColor:pop}}/>:b.type==="button"?cta:
          chat?<Section style={{padding:"12px 16px",borderRadius:17,backgroundColor:"#fff",width:"88%",margin:i%2?"0 0 0 auto":"0 auto 0 0"}}>{body}</Section>:
          b.treatment==="fact"?<Section style={{padding:16,backgroundColor:tint,borderRadius:14}}>{body}</Section>:body}
      </Section></>}
  </Section>;
}
export function SassyFooter({canvas=false}:{canvas?:boolean}){
  return <Section style={{backgroundColor:"#2e2428",borderTop:"5px solid "+pop,padding:26,textAlign:"center"}}>
    <Text style={{fontFamily:sassyFont,fontSize:13,lineHeight:"21px",color:"#fff",margin:0}}>
      Sassy+Co · Fragrance Marketing Group, LLC<br/>7925 Stone Creek Dr #130, Chanhassen, MN 55317<br/>
      {canvas?<u>Unsubscribe</u>:<Link style={{color:"#fff",textDecoration:"underline"}} href="{{unsubscribeUrl}}">Unsubscribe</Link>}
    </Text>
  </Section>;
}
export function SassyEmail({d}:{d:Design}){
  return <Html lang="en">
    <Head><Font fontFamily="Geist" fallbackFontFamily={["Arial","sans-serif"]} webFont={{url:"https://cdn.jsdelivr.net/npm/@fontsource-variable/geist@5/files/geist-latin-wght-normal.woff2",format:"woff2"}} fontWeight="100 900"/></Head>
    <Body style={{margin:0,padding:0,fontFamily:sassyFont,backgroundColor:tint}}>
      <Container style={{width:"100%",maxWidth:600,backgroundColor:"#fff",margin:"0 auto"}}>
        <Section style={{padding:"18px 0",textAlign:"center"}}><Link href={sassySite}><Img alt="Sassy+Co" width="140" height="56" src={emailLogoFor("sassy","#fff").url} style={{display:"block",margin:"auto"}}/></Link></Section>
        {d.blocks.map((_,i)=>pairStart(d.blocks,i-1)?null:pairStart(d.blocks,i)?
          <Section key={i} style={{padding:"0 10px"}}><Row>{[i,i+1].map(n=><Column key={n} width="50%" style={{width:"50%",verticalAlign:"top"}}>
            <SassySection d={d} i={n}/></Column>)}</Row></Section> : <SassySection d={d} i={i} key={i}/>)}
        <SassyFooter/>
      </Container>
    </Body>
  </Html>;
}
