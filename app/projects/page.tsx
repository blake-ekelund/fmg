import Projects from "@/components/projects/Projects";

export default async function ProjectsPage({searchParams}:{searchParams:Promise<{new?:string;board?:string}>}){
  const query=await searchParams;
  return <Projects create={query.new==="1"} board={query.board}/>;
}
