// Cloudflare's logo in ASCII. "|" splits each line into the orange cloud and the amber one; it isn't drawn.
const ART = String.raw`
                                ._ppp8888888qqq_,
                             _pp88888888888888888q_,
                           _p88888888888888888888888q,
                         .p888888888888888888888888888p
                        _888888888888888888888888888888q,
              __ppqqqq__88888888888888888888888888888888q,
            _p8888888888888888888888888888888888888888888p
           q888888888888888888888888888888888888888888888P| pqqqq__
          .888888888888888888888888888888888888888888888P| q88888888q_,
          :888888888888888888888888888888888888888888888'|.888888888888q,
      _pppq8888888888888888888888888888888888888888888P|  '88888888888888_
   _p88888888888888888888888888888888888888888888888"'|    "88888888888888p
 .p88888888888888888P""""""""""""""""""""""""""""'|          '"""""""888888,
.p8888888888888888888888888888888888888888888qqqqq_|      _pppq888888888888b
q88888888888888888888888888888888888888888888888888p|   _p888888888888888888
8888888888888888888888888888888888888888888888888888| .p88888888888888888888
888888888888888888888888888888888888888888888888888"| d88888888888888888888P
`
  .split("\n")
  .slice(1, -1)
  .map((line) => line.split("|"));

// 75 columns: the font shrinks with the viewport so the logo fits a phone (about 8px at 390px wide).
export function CloudflareLogo() {
  return (
    <pre role="img" aria-label="Cloudflare logo" className="my-[1.3em] px-[1ch] font-term text-[min(1em,2.1vw)] leading-[1.15]">
      {ART.map(([big = "", small = ""], y) => (
        <div key={y} aria-hidden="true">
          <span className="text-term-orange">{big}</span>
          <span className="text-term-amber">{small}</span>
        </div>
      ))}
    </pre>
  );
}
