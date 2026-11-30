import { Provider } from 'react-redux';
import { RouterProvider } from 'react-router-dom';
import { store } from '../store';
import { router } from './router';
import SocketProvider from './SocketProvider';
import { WhiteLabelProvider } from './WhiteLabelProvider';

export default function Providers() {
  return (
    <Provider store={store}>
      <WhiteLabelProvider>
        <SocketProvider>
          <RouterProvider router={router} />
        </SocketProvider>
      </WhiteLabelProvider>
    </Provider>
  );
}
