// Shared product columns for the catalog and the results Sage is looking at.
export default function ProductIdentity({part,name}:{part:string;name?:string|null}){
  return <>
    <td className="px-3 py-2.5 font-mono text-xs text-gray-600 whitespace-nowrap">{part}</td>
    <td className="px-3 py-2.5 font-medium text-gray-900 max-w-[220px] truncate">{name}</td>
  </>;
}
