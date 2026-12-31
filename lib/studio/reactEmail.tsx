import React from "react";
import { isNi } from "./ni";
import { NiEmail } from "./niEmail";
import { SassyEmail } from "./sassyEmail";
import { isSassy } from "./sassy";
import { Body, Button, Column, Container, Head, Heading, Hr, Html, Img, Link, Row, Section, Text, render } from "react-email";
import { EmailCopy } from "@/components/studio/EmailCopy";
import { knownLogoSize } from "@/lib/email/brandLogo";
import { SLIDE_THEMES } from "@/lib/social/theme";
import { masthead, palette } from "./email";
import { parseDesign, StudioError, type Block, type Brand, type Design } from "./design";

const sans = "Arial, Helvetica, sans-serif";
const responsive = [
  "@media only screen and (max-width:560px){",
  ".fmg-stack{display:block!important;width:100%!important;max-width:100%!important;box-sizing:border-box!important}",
  ".fmg-copy{padding:22px 25px 28px!important;text-align:center!important}",
  ".fmg-copy .fmg-button,.fmg-copy .fmg-button td{text-align:center!important}",
  ".fmg-photo{padding:16px 0 0!important}",
  ".fmg-photo img{max-width:235px!important}",
  ".fmg-hero{padding:28px 22px!important}",
  ".fmg-head{font-size:32px!important;text-wrap:balance}",
  ".fmg-product{font-size:26px!important}",
  ".fmg-body{padding:0!important}",
  "}",
].join("");

function Panel({b,brand,index}:{b:Block;brand:Brand;index:number}) {
  const p=palette(brand,b.tone);
  const split=b.type==="spotlight";
  const hero=b.type==="hero";
  const ni=brand==="NI";
  const align=split?"left":b.align;
  const url=b.href.startsWith("/")?"https://"+SLIDE_THEMES[brand].site+b.href:b.href;
  const image=b.image && <Img src={b.image} width={split?270:600} alt={b.alt}
    style={{width:"100%",maxWidth:split?270:600,height:"auto",margin:"0 auto",display:"block",border:0}}/>;
  const photo=image && (url?<Link href={url} style={{display:"block"}}>{image}</Link>:image);
  const label=b.type==="button"?b.text:b.label;
  const cta=label && <Button href={url||undefined} style={{display:"inline-block",fontFamily:sans,fontSize:15,
    textDecoration:"none",padding:"14px 24px",fontWeight:600,borderRadius:p.radius,
    color:p.onAccent,backgroundColor:p.accent,lineHeight:"18px"}}>{label}</Button>;
  const heading=<Heading as={hero?"h1":"h2"} className={split?"fmg-product":"fmg-head"} style={{fontFamily:ni?"Georgia, 'Times New Roman', serif":sans,
    fontSize:split?29:hero?42:34,fontWeight:ni?400:700,lineHeight:"117%",letterSpacing:ni?"-0.7px":"-1px",
    color:p.ink,margin:0,whiteSpace:"pre-line",overflowWrap:"anywhere"}}><EmailCopy b={b}/></Heading>;
  const panel=<>
    {b.kicker && <Text style={{font:"bold 11px/16px Arial, sans-serif",letterSpacing:"1.7px",color:p.small,margin:"0 0 12px"}}>{b.kicker.toUpperCase()}</Text>}
    {heading}
    {b.detail && <Text style={{fontFamily:sans,fontSize:16,lineHeight:"24px",color:p.ink,whiteSpace:"pre-line",margin:"14px 0 0"}}><EmailCopy b={b} field="detail"/></Text>}
    {cta && <Section className="fmg-button" style={{marginTop:20,textAlign:align}}>{cta}</Section>}
  </>;
  const picture=<Column className="fmg-stack fmg-photo" width="47%" style={{width:"47%",padding:b.align==="right"?"18px 12px 18px 0":"18px 0 18px 12px",verticalAlign:"middle"}}>{photo}</Column>;
  return <Section data-studio-block={index} style={{backgroundColor:p.bg,color:p.ink,fontFamily:sans,textAlign:align,width:"100%"}}>
    {split ? <Row>
      {b.align!=="right" && picture}
      <Column className="fmg-stack fmg-copy" width="53%" style={{padding:"34px 28px",width:"53%",verticalAlign:"middle",textAlign:"left"}}>{panel}</Column>
      {b.align==="right" && picture}
    </Row> : hero ? <>{photo}<Section className="fmg-hero" style={{padding:"36px 38px 38px",textAlign:align}}>{panel}</Section></> :
    b.type==="image"?photo:
    <Section style={{padding:"18px 30px",textAlign:align}}>
      {b.type==="heading"?heading:b.type==="button"?cta:b.type==="divider"?
        <Hr style={{borderColor:p.small,margin:0}}/>:
        <Text style={{margin:0,fontFamily:sans,color:p.ink,fontSize:17,lineHeight:"26px",whiteSpace:"pre-line"}}><EmailCopy b={b}/></Text>}
    </Section>}
  </Section>;
}

function StudioEmail({d}:{d:Design}) {
  const logo=masthead(d.brand);
  const size=knownLogoSize(logo.url);
  const dark=palette(d.brand,"dark");
  return <Html lang="en">
    <Head><style>{responsive}</style></Head>
    <Body className="fmg-body" style={{margin:0,padding:"20px 10px",backgroundColor:"#f2f4f4",fontFamily:sans}}>
      <Container style={{width:"100%",maxWidth:"600px",backgroundColor:"#fff",margin:"0 auto"}}>
        <Section style={{backgroundColor:logo.bg,textAlign:"center",padding:"24px 16px"}}>
          <Img src={logo.url} alt={logo.name} width={size?.w} style={{maxWidth:"100%",height:"auto",display:"block",margin:"0 auto",color:logo.ink}}/>
        </Section>
        {d.blocks.map((b,index)=><Panel key={index} b={b} brand={d.brand} index={index}/>)}
        <Section style={{textAlign:"center",padding:"22px 20px",backgroundColor:dark.bg}}>
          <Text style={{fontFamily:sans,fontSize:12,lineHeight:"20px",color:dark.ink,margin:0}}>
            You’re receiving emails from {logo.name}.{" "}
            <Link href="{{unsubscribeUrl}}" style={{color:dark.ink,textDecoration:"underline"}}>Unsubscribe</Link>
          </Text>
        </Section>
      </Container>
    </Body>
  </Html>;
}

// The FMG HTML pipeline inserts the preheader once from preview_text on
// preview/send. Keep the approved raw HTML independent of that field.
export async function renderStudioEmail(input:Design) {
  const d=parseDesign(input);
  if (d.kind!=="email") throw new StudioError("Select an email design.");
  return render(isNi(d)?<NiEmail d={d}/>:isSassy(d)?<SassyEmail d={d}/>:<StudioEmail d={d}/>);
}
