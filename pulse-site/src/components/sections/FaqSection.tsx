import { FAQ } from '../../config/site'
import { Accordion, Button, SectionHead } from '../ui'

export function FaqSection() {
  return (
    <section id="faq" className="py-24 sm:py-28">
      <div className="container-x grid gap-10 lg:grid-cols-[1fr_1.6fr] lg:gap-16">
        <div className="lg:sticky lg:top-28 lg:self-start">
          <SectionHead title="Questions, answered" lead="The things people usually ask before their first campaign." />
          <p className="mt-8 text-[15px] text-mut">Still have questions?</p>
          <Button to="/contact" variant="ghost" className="mt-3">Contact us</Button>
        </div>
        <Accordion items={FAQ} />
      </div>
    </section>
  )
}
