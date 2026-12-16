// Shared by the initial server HTML and the interactive help dialog.
export function modeHelp(jump, legacy) {
  if (jump)
    return `<p>Høyest poengsum vinner. Du får 60 poeng på den røde K-linjen ved 3 m og 0,3 poeng mer eller mindre per cm. Bare stående hopp teller.</p>
    <ol>
      <li><b>Velg startbom.</b> Høyere tall gir mer fart. Slipp med mellomrom.</li>
      <li><b>Ta sats.</b> Se på hoppkanten og trykk én gang på mellomrom eller Sats. Etterpå ser du hvor godt du traff.</li>
      <li><b>Fly i balanse.</b> Bruk ↓ for å løfte tuppen og ↑ for å senke den. ← og → virker også. Sikt på 15° mot fartsretningen, og slipp tasten. For høy vinkel gir ekstra luftmotstand. Juster bare hvis du trenger det før landing.</li>
    </ol>
    <p>R starter på nytt. Esc setter hoppet på pause.</p>`
  if (legacy)
    return `<p>Kjør fra toppen til dalen. Samle poeng underveis og kom hel ned for å beholde dem.</p>
    <ol>
      <li><b>Finn linjen.</b> Start i midten for en trygg tur. Velg en side for å utforske fjellet. Slipp med mellomrom.</li>
      <li><b>Ta sjanser.</b> Len deg med ← og → i vekslende svinger. Passer tett på stein og trær. I lufta senker ↑ tuppen og ↓ løfter den. Land flatt mot snøen.</li>
      <li><b>Bygg en kombinasjon.</b> Gjør neste trekk før bonusen forsvinner for opptil doble poeng. Du får 100 ekstra i dalen.</li>
    </ol>
    <p>En ny fjellkode hver dag. Nytt fjell gir en annen tur. Deler du resultatet, får vennene dine samme fjell.</p>`
  return `<p>Du har ti minutter i høyfjellet over tregrensen. Velg en bratt linje over skavlene eller sving rundt skrentene.</p>
    <ol>
      <li><b>Velg linje.</b> Bruk ← og → for å svinge. Trykk mellomrom for et lite hopp når skien har snøkontakt.</li>
      <li><b>Samle poeng.</b> Veksle mellom svinger, kjør tett på steiner og land mykt. ↑ senker tuppen og ↓ løfter den. Kombiner trekk for inntil doble poeng.</li>
      <li><b>Behold poengene.</b> Turen avsluttes ved fall, når tiden er ute eller når du velger Avslutt tur i pausen. Du kan dele alle turer med poeng.</li>
    </ol>
    <p>En ny fjellkode hver dag. Nytt fjell gir en annen tur. Deler du resultatet, får vennene dine samme fjell.</p>`
}
