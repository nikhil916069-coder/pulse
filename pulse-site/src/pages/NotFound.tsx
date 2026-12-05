import { Button, Waveform } from '../components/ui'
import { useSeo } from '../hooks/useSeo'

export default function NotFound() {
  useSeo('Page not found')
  return (
    <section className="container-x grid min-h-[65vh] place-items-center py-20 text-center">
      <div>
        <Waveform active={false} bars={24} className="mx-auto justify-center" />
        <p className="mt-6 font-mono text-[14px] text-mut">404</p>
        <h1 className="mt-2 text-[clamp(34px,5vw,54px)] font-extrabold">This line seems to be dead</h1>
        <p className="mx-auto mt-4 max-w-md text-mut">The page you were looking for does not exist or has moved. Here are a few places to pick things back up.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button to="/">Go home</Button>
          <Button to="/docs" variant="ghost">Read the docs</Button>
          <Button to="/contact" variant="ghost">Contact us</Button>
        </div>
      </div>
    </section>
  )
}
