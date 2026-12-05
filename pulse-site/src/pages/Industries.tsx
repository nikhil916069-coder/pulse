import { Button, PageHero } from '../components/ui'
import { useSeo } from '../hooks/useSeo'
import { IndustriesGrid } from '../components/sections/IndustriesGrid'

export default function Industries() {
  useSeo('Industries', 'How businesses in real estate, healthcare, education, e-commerce and more use AI voice agents.')
  return (
    <>
      <PageHero title="Built around how your industry actually uses the phone" lead="Each industry has its own rhythm of enquiries, reminders and bookings. Pick yours to see a typical workflow and a sample call.">
        <Button to="/contact?topic=demo" variant="ghost">Ask about your use case</Button>
      </PageHero>
      <IndustriesGrid />
    </>
  )
}
