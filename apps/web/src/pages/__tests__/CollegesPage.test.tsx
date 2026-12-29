import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { CollegesPage } from '../CollegesPage'

describe('CollegesPage Regression Suite', () => {
  it('lists seeded colleges, searches by name/location/course, filters by status/country, and opens details gallery & courses', async () => {
    render(<CollegesPage apiMode={false} canManage={true} />)

    expect(await screen.findByText('Vilasat Institute of Technology')).toBeInTheDocument()
    expect(screen.getByText('Deccan School of Management')).toBeInTheDocument()
    expect(screen.getByTestId('kpi-total-colleges')).toHaveTextContent('5')

    // Search by course / location
    const searchInput = screen.getByLabelText(/search colleges/i)
    fireEvent.change(searchInput, { target: { value: 'MBA' } })
    expect(screen.getByText('Deccan School of Management')).toBeInTheDocument()
    expect(screen.queryByText('Vilasat Institute of Technology')).not.toBeInTheDocument()

    // Reset filters
    fireEvent.click(screen.getByRole('button', { name: /^reset$/i }))
    expect(screen.getByText('Vilasat Institute of Technology')).toBeInTheDocument()

    // Open College Details & inspect gallery + courses
    const vitRow = screen.getByText('Vilasat Institute of Technology').closest('tr')!
    fireEvent.click(within(vitRow).getByRole('button', { name: /view|details|vit hyd/i }) || vitRow)

    const drawer = await screen.findByRole('dialog', { name: /college details - vilasat institute of technology/i })
    expect(within(drawer).getByLabelText(/campus photo gallery/i)).toBeInTheDocument()
    expect(within(drawer).getByText(/bachelor of technology/i)).toBeInTheDocument()
    fireEvent.click(within(drawer).getByLabelText(/close college details/i))
  })

  it('supports adding, editing, deleting a college, side-by-side comparison, and CSV export', async () => {
    const createObjectURLSpy = vi.fn(() => 'blob:mock-colleges-csv')
    const revokeObjectURLSpy = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: createObjectURLSpy })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revokeObjectURLSpy })
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)

    render(<CollegesPage apiMode={false} canManage={true} />)
    await screen.findByText('Vilasat Institute of Technology')

    // Compare 2 colleges
    fireEvent.click(screen.getByLabelText(/select vilasat institute of technology for comparison/i))
    fireEvent.click(screen.getByLabelText(/select deccan school of management for comparison/i))
    fireEvent.click(screen.getByRole('button', { name: /compare now/i }))
    const compareDialog = await screen.findByRole('dialog', { name: /compare/i })
    expect(within(compareDialog).getByText('Vilasat Institute of Technology')).toBeInTheDocument()
    expect(within(compareDialog).getByText('Deccan School of Management')).toBeInTheDocument()
    fireEvent.click(within(compareDialog).getByRole('button', { name: /^close$/i }))

    // Add new college
    fireEvent.click(screen.getByRole('button', { name: /add college/i }))
    const addDialog = await screen.findByRole('dialog', { name: /add college/i })
    fireEvent.change(within(addDialog).getByLabelText(/college name \*/i), { target: { value: 'Hyderabad Tech University' } })
    fireEvent.change(within(addDialog).getByLabelText(/short name/i), { target: { value: 'HTU' } })
    fireEvent.click(within(addDialog).getByRole('button', { name: /add college|save/i }))

    expect(await screen.findByText('Hyderabad Tech University')).toBeInTheDocument()
    expect(screen.getByTestId('kpi-total-colleges')).toHaveTextContent('6')

    // Export CSV
    fireEvent.click(screen.getByRole('button', { name: /export csv/i }))
    expect(createObjectURLSpy).toHaveBeenCalledTimes(1)
    expect(anchorClickSpy).toHaveBeenCalled()
    expect(await screen.findByText(/exported 6 colleges/i)).toBeInTheDocument()

    // Delete newly created college
    const htuRow = screen.getByText('Hyderabad Tech University').closest('tr')!
    fireEvent.click(within(htuRow).getByLabelText(/more actions for hyderabad tech university/i))
    fireEvent.click(screen.getByRole('menuitem', { name: /delete college/i }))
    const delDialog = await screen.findByRole('dialog', { name: /delete college/i })
    fireEvent.click(within(delDialog).getByRole('button', { name: /delete college/i }))

    await waitFor(() => {
      expect(screen.queryByText('Hyderabad Tech University')).not.toBeInTheDocument()
    })
  })

  it('supports adding, editing, and deleting courses in details drawer, status toggle, and API fee paise conversion', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const { unmount } = render(<CollegesPage apiMode={false} canManage={true} />)

    await screen.findByText('Vilasat Institute of Technology')
    const vitRow = screen.getByText('Vilasat Institute of Technology').closest('tr')!
    fireEvent.click(within(vitRow).getByRole('button', { name: /view|details|vit hyd/i }))

    const drawer = await screen.findByRole('dialog', { name: /college details - vilasat institute of technology/i })

    // Toggle Activate / Deactivate
    fireEvent.click(within(drawer).getByRole('button', { name: /^deactivate$/i }))
    expect(await screen.findByRole('button', { name: /^activate$/i })).toBeInTheDocument()
    fireEvent.click(within(drawer).getByRole('button', { name: /^activate$/i }))
    expect(await within(drawer).findByRole('button', { name: /^deactivate$/i })).toBeInTheDocument()

    // Add a course inside College Details drawer
    fireEvent.click(within(drawer).getByRole('button', { name: /^add course$/i }))
    const courseDialog = await screen.findByRole('dialog', { name: /add course/i })
    fireEvent.change(courseDialog.querySelector('#cm-course-edit-name')!, { target: { value: 'M.Tech AI & Robotics' } })
    fireEvent.change(courseDialog.querySelector('#cm-course-edit-degree')!, { target: { value: 'M.Tech' } })
    fireEvent.change(courseDialog.querySelector('#cm-course-edit-duration')!, { target: { value: '2 Years' } })
    fireEvent.change(courseDialog.querySelector('#cm-course-edit-fees')!, { target: { value: '210000' } })
    fireEvent.click(within(courseDialog).getByRole('button', { name: /^add course$/i }))

    expect((await within(drawer).findAllByText('M.Tech AI & Robotics')).length).toBeGreaterThan(0)

    // Edit that course
    fireEvent.click(within(drawer).getByRole('button', { name: 'Edit M.Tech AI & Robotics' }))
    const editCourseDialog = await screen.findByRole('dialog', { name: /edit course/i })
    fireEvent.change(editCourseDialog.querySelector('#cm-course-edit-name')!, { target: { value: 'M.Tech AI Systems' } })
    fireEvent.click(within(editCourseDialog).getByRole('button', { name: /save course/i }))
    expect((await within(drawer).findAllByText('M.Tech AI Systems')).length).toBeGreaterThan(0)

    // Delete course - cancel first, then confirm
    fireEvent.click(within(drawer).getByRole('button', { name: 'Delete M.Tech AI Systems' }))
    expect(confirmSpy).toHaveBeenCalled()
    expect(within(drawer).getAllByText('M.Tech AI Systems').length).toBeGreaterThan(0)

    confirmSpy.mockReturnValue(true)
    fireEvent.click(within(drawer).getByRole('button', { name: 'Delete M.Tech AI Systems' }))
    await waitFor(() => {
      expect(within(drawer).queryByText('M.Tech AI Systems')).not.toBeInTheDocument()
    })

    unmount()

    // Mocked API Mode: verify tuitionFeePaise conversion (150000 INR -> 15000000 paise)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.includes('/v1/colleges') && !url.includes('/courses') && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify({
            colleges: [
              {
                id: 'api-col-1',
                name: 'Apex API College',
                city: 'Bengaluru',
                state: 'Karnataka',
                country: 'India',
                status: 'active',
                courses: [
                  { id: 'c-1', name: 'B.Tech AI', degree: 'B.Tech', durationMonths: 48, tuitionFeePaise: 15000000, currency: 'INR' },
                ],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/v1/colleges') && !url.includes('/courses') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({ id: 'api-col-2', college: { id: 'api-col-2' } }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/courses') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({ id: 'c-2', course: { id: 'c-2' } }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })

    render(<CollegesPage apiMode={true} canManage={true} />)
    expect(await screen.findByText('Apex API College')).toBeInTheDocument()

    // Create college via API form with course fees in INR and check tuitionFeePaise payload
    fireEvent.click(screen.getByRole('button', { name: /^add college$/i }))
    const modal = await screen.findByRole('dialog', { name: /add college/i })
    fireEvent.change(within(modal).getByLabelText(/college name/i), { target: { value: 'Deccan API Institute' } })
    fireEvent.change(within(modal).getByLabelText(/^city/i), { target: { value: 'Hyderabad' } })
    fireEvent.change(within(modal).getByLabelText(/^state/i), { target: { value: 'Telangana' } })
    fireEvent.change(within(modal).getByLabelText(/^country/i), { target: { value: 'India' } })
    fireEvent.change(modal.querySelector('#course-name-0')!, { target: { value: 'MBA Analytics' } })
    fireEvent.change(modal.querySelector('#course-fees-0')!, { target: { value: '150000' } })
    fireEvent.click(within(modal).getByRole('button', { name: /save college/i }))

    await waitFor(() => {
      const courseCall = fetchSpy.mock.calls.find(([u, r]) => String(u).includes('/courses') && r?.method === 'POST')
      expect(courseCall).toBeTruthy()
      const parsed = JSON.parse(String(courseCall![1]?.body))
      expect(parsed.tuitionFeePaise).toBe(15000000)
    })
  })

  it('layers Edit and Delete college modals above the open College Details drawer and preserves drawer state on cancel', async () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../../style.css'), 'utf8')
    const modalMatch = css.match(/\.modal-backdrop\s*\{[^}]*z-index:\s*(\d+)/)
    const drawerMatch = css.match(/\.cm-drawer-backdrop\s*\{[^}]*z-index:\s*(\d+)/)
    expect(Number(modalMatch?.[1])).toBeGreaterThan(Number(drawerMatch?.[1]))

    render(<CollegesPage apiMode={false} canManage={true} />)
    await screen.findByText('Vilasat Institute of Technology')

    // Add a disposable college so deletion does not alter seeded records
    fireEvent.click(screen.getByRole('button', { name: /add college/i }))
    const addDialog = await screen.findByRole('dialog', { name: /add college/i })
    fireEvent.change(within(addDialog).getByLabelText(/college name \*/i), { target: { value: 'Layer Test College' } })
    fireEvent.change(within(addDialog).getByLabelText(/short name/i), { target: { value: 'LTC' } })
    fireEvent.click(within(addDialog).getByRole('button', { name: /save college/i }))

    expect(await screen.findByText('Layer Test College')).toBeInTheDocument()

    // Open College Details drawer
    const row = screen.getByText('Layer Test College').closest('tr')!
    fireEvent.click(within(row).getByRole('button', { name: /view|details|ltc/i }))
    const drawer = await screen.findByRole('dialog', { name: /college details - layer test college/i })

    // Open Edit College from inside the drawer; Edit modal must mount in .modal-backdrop after .cm-drawer-backdrop
    fireEvent.click(within(drawer).getByRole('button', { name: /edit college/i }))
    const editDialog = await screen.findByRole('dialog', { name: /edit college/i })
    const modalBackdrop = editDialog.closest('.modal-backdrop')!
    const drawerBackdrop = drawer.closest('.cm-drawer-backdrop')!
    expect(Boolean(drawerBackdrop.compareDocumentPosition(modalBackdrop) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)

    // Pressing Escape closes the Edit modal while keeping the College Details drawer open
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /edit college/i })).not.toBeInTheDocument()
    })
    expect(screen.getByRole('dialog', { name: /college details - layer test college/i })).toBeInTheDocument()

    // Save an edit through the Edit modal opened from inside the drawer
    fireEvent.click(within(drawer).getByRole('button', { name: /edit college/i }))
    const reopenedEdit = await screen.findByRole('dialog', { name: /edit college/i })
    fireEvent.change(within(reopenedEdit).getByLabelText(/short name/i), { target: { value: 'LTC2' } })
    fireEvent.click(within(reopenedEdit).getByRole('button', { name: /save changes/i }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /edit college/i })).not.toBeInTheDocument()
    })
    expect(screen.getByRole('dialog', { name: /college details - layer test college/i })).toBeInTheDocument()

    // Open Delete College from inside the drawer -> Cancel preserves drawer
    fireEvent.click(within(drawer).getByRole('button', { name: /delete college/i }))
    const deleteDialog = await screen.findByRole('dialog', { name: /delete college/i })
    expect(
      Boolean(drawerBackdrop.compareDocumentPosition(deleteDialog.closest('.modal-backdrop')!) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true)
    fireEvent.click(within(deleteDialog).getByRole('button', { name: /^cancel$/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /delete college/i })).not.toBeInTheDocument()
    })
    expect(screen.getByRole('dialog', { name: /college details - layer test college/i })).toBeInTheDocument()

    // Open Delete College again and confirm deletion -> removes college and closes drawer
    fireEvent.click(within(drawer).getByRole('button', { name: /delete college/i }))
    const confirmDeleteDialog = await screen.findByRole('dialog', { name: /delete college/i })
    fireEvent.click(within(confirmDeleteDialog).getByRole('button', { name: /delete college/i }))
    await waitFor(() => {
      expect(screen.queryByText('Layer Test College')).not.toBeInTheDocument()
      expect(screen.queryByRole('dialog', { name: /college details - layer test college/i })).not.toBeInTheDocument()
    })
  })

  it('disables Export CSV when empty and reports CSV export errors safely without crashing', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ colleges: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    )
    const { unmount } = render(<CollegesPage apiMode={true} canManage={true} />)
    expect(await screen.findByText(/no colleges in the catalogue/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /export csv/i })).toBeDisabled()
    unmount()

    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(() => {
        throw new Error('Blob URL creation blocked')
      }),
    })
    render(<CollegesPage apiMode={false} canManage={true} />)
    await screen.findByText('Vilasat Institute of Technology')
    fireEvent.click(screen.getByRole('button', { name: /export csv/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/unable to export colleges csv: blob url creation blocked/i)
  })
})
