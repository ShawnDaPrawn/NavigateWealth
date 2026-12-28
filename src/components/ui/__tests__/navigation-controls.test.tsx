import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import * as S from '../sidebar';
import * as B from '../breadcrumb';
import * as P from '../pagination';
import * as C from '../carousel';
import * as F from '../form';
import { Slider } from '../slider';
import { ScrollRow } from '../scroll-row';
import { AspectRatio } from '../aspect-ratio';

const carousel = vi.hoisted(() => ({
  on: vi.fn(),
  off: vi.fn(),
  scrollPrev: vi.fn(),
  scrollNext: vi.fn(),
  canScrollNext: () => true,
  canScrollPrev: () => false,
}));
vi.mock('embla-carousel-react', () => ({ default: () => [null, carousel] }));

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.cookie = 'sidebar_state=; max-age=0; path=/';
});

it('toggles the desktop sidebar from its button and keyboard and persists the selected state', () => {
  const { container } = render(
    <S.SidebarProvider>
      <S.Sidebar collapsible="icon">
        <S.SidebarHeader>Accounts</S.SidebarHeader>
        <S.SidebarContent>
          <S.SidebarGroup>
            <S.SidebarGroupLabel>Clients</S.SidebarGroupLabel>
            <S.SidebarGroupContent>
              <S.SidebarMenu>
                <S.SidebarMenuItem>
                  <S.SidebarMenuButton isActive>Pending</S.SidebarMenuButton>
                  <S.SidebarMenuBadge>2</S.SidebarMenuBadge>
                </S.SidebarMenuItem>
              </S.SidebarMenu>
            </S.SidebarGroupContent>
          </S.SidebarGroup>
        </S.SidebarContent>
        <S.SidebarFooter>Team</S.SidebarFooter>
      </S.Sidebar>
      <S.SidebarInset>
        <S.SidebarTrigger />
      </S.SidebarInset>
    </S.SidebarProvider>,
  );
  const sidebar = container.querySelector('[data-slot="sidebar"]');
  expect(sidebar?.getAttribute('data-state')).toBe('expanded');
  expect(screen.getByText('Pending').getAttribute('data-active')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Toggle Sidebar' }));
  expect(sidebar?.getAttribute('data-state')).toBe('collapsed');
  expect(document.cookie).toContain('sidebar_state=false');
  fireEvent.keyDown(window, { key: 'b', ctrlKey: true });
  expect(sidebar?.getAttribute('data-state')).toBe('expanded');
  expect(document.cookie).toContain('sidebar_state=true');
});

it('marks the current page and preserves breadcrumb and paging destinations', () => {
  render(
    <>
      <B.Breadcrumb>
        <B.BreadcrumbList>
          <B.BreadcrumbItem>
            <B.BreadcrumbLink href="/clients">Clients</B.BreadcrumbLink>
          </B.BreadcrumbItem>
          <B.BreadcrumbSeparator />
          <B.BreadcrumbItem>
            <B.BreadcrumbPage>Holdings</B.BreadcrumbPage>
          </B.BreadcrumbItem>
        </B.BreadcrumbList>
      </B.Breadcrumb>
      <P.Pagination>
        <P.PaginationContent>
          <P.PaginationItem>
            <P.PaginationPrevious href="?p=1" />
          </P.PaginationItem>
          <P.PaginationItem>
            <P.PaginationLink isActive href="?p=2">
              2
            </P.PaginationLink>
          </P.PaginationItem>
          <P.PaginationItem>
            <P.PaginationNext href="?p=3" />
          </P.PaginationItem>
        </P.PaginationContent>
      </P.Pagination>
    </>,
  );
  expect(screen.getByText('Holdings').getAttribute('aria-current')).toBe('page');
  expect(screen.getByText('Clients').getAttribute('href')).toBe('/clients');
  expect(screen.getByText('2').getAttribute('aria-current')).toBe('page');
  expect(screen.getByLabelText('Go to next page').getAttribute('href')).toBe('?p=3');
  expect(screen.getByLabelText('Go to previous page').getAttribute('href')).toBe('?p=1');
});

it('disables previous on the first slide and forwards click and arrow navigation', () => {
  const { unmount } = render(
    <C.Carousel>
      <C.CarouselContent>
        <C.CarouselItem>Report</C.CarouselItem>
      </C.CarouselContent>
      <C.CarouselPrevious />
      <C.CarouselNext />
    </C.Carousel>,
  );
  expect(screen.getByRole('button', { name: 'Previous slide' }).hasAttribute('disabled')).toBe(
    true,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Next slide' }));
  fireEvent.keyDown(screen.getByRole('region'), { key: 'ArrowRight' });
  fireEvent.keyDown(screen.getByRole('region'), { key: 'ArrowLeft' });
  expect(carousel.scrollNext).toHaveBeenCalledTimes(2);
  expect(carousel.scrollPrev).toHaveBeenCalledOnce();
  unmount();
  expect(carousel.off).toHaveBeenCalledWith('select', expect.any(Function));
});

function RequiredField() {
  const form = useForm({ defaultValues: { name: '' } });
  return (
    <F.Form {...form}>
      <form onSubmit={form.handleSubmit(() => {})}>
        <F.FormField
          control={form.control}
          name="name"
          rules={{ required: 'Name required' }}
          render={({ field }) => (
            <F.FormItem>
              <F.FormLabel>Account</F.FormLabel>
              <F.FormControl>
                <input {...field} />
              </F.FormControl>
              <F.FormDescription>Legal name</F.FormDescription>
              <F.FormMessage />
            </F.FormItem>
          )}
        />
        <button>Save</button>
      </form>
    </F.Form>
  );
}

it('connects descriptions and validation errors to the input and clears the error on correction', async () => {
  render(<RequiredField />);
  const input = screen.getByLabelText('Account');
  expect(input.getAttribute('aria-describedby')).toBe(screen.getByText('Legal name').id);
  fireEvent.click(screen.getByText('Save'));
  const message = await screen.findByText('Name required');
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(input.getAttribute('aria-describedby')).toContain(message.id);
  fireEvent.change(input, { target: { value: 'Example' } });
  await screen.findByRole('textbox', { description: 'Legal name' });
  expect(screen.queryByText('Name required')).toBeNull();
});

it('hands its name to the part that is moved', () => {
  render(<Slider aria-label="Font size" defaultValue={[12]} />);
  expect(screen.getByRole('slider', { name: 'Font size' })).toBeTruthy();
});

it('exposes both ends of a range and increments by the configured step', () => {
  const change = vi.fn();
  render(<Slider min={0} max={100} step={5} defaultValue={[20, 80]} onValueChange={change} />);
  const thumbs = screen.getAllByRole('slider');
  expect(thumbs.map((t) => t.getAttribute('aria-valuenow'))).toEqual(['20', '80']);
  fireEvent.keyDown(thumbs[0], { key: 'ArrowRight' });
  expect(change).toHaveBeenCalledWith([25, 80]);
});

it('shows overflow hints on the correct side of a row of aspect-constrained previews', () => {
  render(
    <ScrollRow aria-label="Previews">
      <AspectRatio ratio={2}>Preview</AspectRatio>
    </ScrollRow>,
  );
  expect(screen.getByText('Preview').parentElement?.style.paddingBottom).toBe('50%');
  const row = screen.getByLabelText('Previews');
  Object.defineProperties(row, { scrollWidth: { value: 500 }, clientWidth: { value: 200 } });
  fireEvent.scroll(row);
  expect(row.dataset).toMatchObject({ fadeStart: 'false', fadeEnd: 'true' });
  row.scrollLeft = 300;
  fireEvent.scroll(row);
  expect(row.dataset).toMatchObject({ fadeStart: 'true', fadeEnd: 'false' });
});
