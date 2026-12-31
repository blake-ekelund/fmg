import Projects from "@/components/projects/Projects";

export default async function ProjectPage({params}:{params:Promise<{id:string}>}){
  const {id}=await params;
  return <Projects id={id} key={id}/>;
}
