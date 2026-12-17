import { annualRates } from "@/lib/pricing";

export function DepartmentRates({ signup = false }: { signup?: boolean }) {
  return (
    <aside id="department-pricing" aria-labelledby="rates-heading" className="card w-full min-w-0 max-w-md scroll-mt-5 p-4 text-navy-900 sm:p-6">
      <div className="kicker">Fire &amp; EMS</div>
      <h2 id="rates-heading" className="display mt-1 text-2xl font-bold">Annual department pricing</h2>
      <p className="mt-2 text-sm text-navy-600">Count everyone marked active on your department roster. Each price covers the whole department for one year.</p>
      <table className="mt-5 w-full table-fixed text-left text-[13px] sm:text-sm tabular-nums">
        <caption className="sr-only">Annual rates in US dollars by active member count</caption>
        <thead className="text-xs text-navy-600">
          <tr>
            <th scope="col" className="w-[40%] pb-3">Plan</th>
            <th scope="col" className="px-2 pb-3 text-center">Active members</th>
            <th scope="col" className="w-[26%] pb-3 text-right">Per year</th>
          </tr>
        </thead>
        <tbody>
          {annualRates.map(({ name, range, price }) => (
            <tr key={name} className="border-t border-navy-200">
              <th scope="row" className="py-3 font-medium">{name}</th>
              <td className="px-2 py-3 text-center">{range}</td>
              <td className="py-3 text-right font-bold">{price}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 border-t border-navy-200 pt-4 text-sm text-navy-700">
        <p>Start free. When you need more than five active members, email us with your department name and member count to upgrade.</p>
        <a className="mt-2 inline-block break-all font-semibold text-fire underline" href="mailto:EMSCodeSim@gmail.com?subject=ResponderRoadmap%20Account%20Upgrade">EMSCodeSim@gmail.com</a>
      </div>
      {signup && <a className="mt-4 inline-block text-sm font-semibold text-fire underline lg:hidden" href="#create-department">Back to free signup ↑</a>}
    </aside>
  );
}

